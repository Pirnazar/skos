"""FASHN API (https://docs.fashn.ai). Server-side only: FASHN_API_KEY never reaches the browser.

Flow (API Fundamentals): ``POST /v1/run`` → ``{"id", "error"}``; then ``GET /v1/status/{id}`` until ``status`` is
``completed`` (``output`` = list of images) or ``failed`` (``error = {"name", "message"}``). Intermediate statuses:
``starting``, ``in_queue``, ``processing``. Results are requested with ``return_base64: true`` so FASHN does not keep a
CDN copy of the customer's image for 72 hours (base64 outputs live 60 minutes); we store the image privately.

The two models have different input schemas and must not be mixed:
* ``tryon-v1.6`` — ``model_image``, ``garment_image``, ``category`` (tops | bottoms | one-pieces | auto), ``mode``
  (performance | balanced | quality), ``num_samples``; 1 credit per image;
* ``tryon-max`` — ``product_image``, ``model_image``, ``generation_mode`` (fast | balanced | quality),
  ``resolution`` (1k | 2k | 4k), ``num_images``; 1–5 credits per image.

Logs contain only the provider job ID, HTTP status and error names — never images, base64, URLs or the key.
"""

from __future__ import annotations

import base64
import binascii
import logging

import httpx

from app.core.config import get_settings
from app.modules.wardrobe.providers.base import ProviderError, ProviderStatus, TryOnInput

logger = logging.getLogger("skos.try_on.fashn")

RUNNING = {"starting", "in_queue", "processing"}
# Runtime errors of a failed prediction → provider-neutral codes.
RUNTIME_ERRORS = {
    "ContentModerationError": "moderation_failed",
    "PoseError": "pose_not_detected",
    "ImageLoadError": "image_load_error",
    "InputValidationError": "invalid_input",
    "ThirdPartyError": "provider_unavailable",
    "UnavailableError": "provider_unavailable",
    "PipelineError": "provider_error",
}
MAX_GENERATION_MODE = {"performance": "fast", "balanced": "balanced", "quality": "quality"}


def data_uri(image: bytes, content_type: str = "image/jpeg") -> str:
    return f"data:{content_type};base64,{base64.b64encode(image).decode('ascii')}"


def build_v16_inputs(request: TryOnInput) -> dict:
    return {
        "model_image": data_uri(request.model_image),
        "garment_image": data_uri(request.garment_image),
        "category": request.category,
        "mode": request.mode,
        "garment_photo_type": "auto",
        "num_samples": 1,
        "output_format": "jpeg",
        "return_base64": True,
    }


def build_max_inputs(request: TryOnInput) -> dict:
    return {
        "product_image": data_uri(request.garment_image),
        "model_image": data_uri(request.model_image),
        "generation_mode": MAX_GENERATION_MODE.get(request.mode, "balanced"),
        "resolution": request.resolution,
        "num_images": 1,
        "output_format": "jpeg",
        "return_base64": True,
    }


def build_run_payload(request: TryOnInput) -> dict:
    if request.model_name == "tryon-v1.6":
        return {"model_name": "tryon-v1.6", "inputs": build_v16_inputs(request)}
    if request.model_name == "tryon-max":
        return {"model_name": "tryon-max", "inputs": build_max_inputs(request)}
    raise ProviderError("invalid_input")


def _error_name(body: object) -> str:
    if isinstance(body, dict):
        error = body.get("error")
        if isinstance(error, dict):
            return str(error.get("name") or "")
        if isinstance(error, str):
            return error
    return ""


def http_error(status: int, body: object) -> ProviderError:
    name = _error_name(body)
    if status == 401:
        return ProviderError("provider_not_configured")
    if status == 429:
        if name == "OutOfCredits":
            return ProviderError("provider_out_of_credits")
        return ProviderError("provider_rate_limited", retryable=True)
    if status >= 500:
        return ProviderError("provider_unavailable", retryable=True)
    if status == 400:
        return ProviderError("invalid_input")
    return ProviderError("provider_error")


class FashnProvider:
    name = "fashn"
    is_demo = False

    def __init__(self, *, api_key: str | None = None, base_url: str | None = None, transport=None) -> None:  # type: ignore[no-untyped-def]
        settings = get_settings()
        self.api_key = settings.fashn_api_key if api_key is None else api_key
        self.base_url = (base_url or settings.fashn_base_url).rstrip("/")
        self._transport = transport

    def unavailable_reason(self) -> str | None:
        return None if self.api_key else "provider_not_configured"

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=self.base_url,
            headers={"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"},
            timeout=httpx.Timeout(30.0, connect=10.0),
            transport=self._transport,
            follow_redirects=False,
        )

    async def submit(self, request: TryOnInput) -> str:
        if not self.api_key:
            raise ProviderError("provider_not_configured")
        payload = build_run_payload(request)
        try:
            async with self._client() as client:
                response = await client.post("/run", json=payload)
        except httpx.HTTPError as exc:
            logger.warning("fashn_run_network_error", extra={"error": type(exc).__name__})
            raise ProviderError("provider_unavailable", retryable=True) from None
        body = _json(response)
        if response.status_code != 200:
            logger.warning("fashn_run_failed", extra={"status": response.status_code, "error": _error_name(body)})
            raise http_error(response.status_code, body)
        if not isinstance(body, dict) or not body.get("id") or body.get("error"):
            logger.warning("fashn_run_rejected", extra={"error": _error_name(body)})
            raise ProviderError(RUNTIME_ERRORS.get(_error_name(body), "provider_error"))
        return str(body["id"])[:100]

    async def status(self, provider_job_id: str) -> ProviderStatus:
        try:
            async with self._client() as client:
                response = await client.get(f"/status/{provider_job_id}")
                body = _json(response)
                if response.status_code != 200:
                    logger.warning("fashn_status_failed", extra={"status": response.status_code})
                    raise http_error(response.status_code, body)
                if not isinstance(body, dict):
                    raise ProviderError("provider_error", retryable=True)
                state = body.get("status")
                if state in RUNNING:
                    return ProviderStatus(state="running")
                if state == "completed":
                    output = body.get("output") or []
                    if not output or not isinstance(output[0], str):
                        raise ProviderError("provider_error")
                    image = await _read_output(output[0], self._transport)
                    credits = response.headers.get("x-fashn-credits-used")
                    return ProviderStatus(
                        state="completed",
                        image=image,
                        credits_used=int(credits) if credits and credits.isdigit() else None,
                    )
                if state in ("failed", "canceled"):
                    name = _error_name(body)
                    logger.info("fashn_prediction_failed", extra={"job": provider_job_id, "error": name or state})
                    return ProviderStatus(state="failed", error_code=RUNTIME_ERRORS.get(name, "provider_error"))
                raise ProviderError("provider_error", retryable=True)
        except httpx.HTTPError as exc:
            logger.warning("fashn_status_network_error", extra={"error": type(exc).__name__})
            raise ProviderError("provider_unavailable", retryable=True) from None


def _json(response: httpx.Response) -> object:
    try:
        return response.json()
    except ValueError:
        return None


async def _read_output(output: str, transport=None) -> bytes:  # type: ignore[no-untyped-def]
    if output.startswith("data:"):
        _, _, encoded = output.partition(",")
        try:
            return base64.b64decode(encoded, validate=True)
        except (binascii.Error, ValueError):
            raise ProviderError("provider_error") from None
    if not output.startswith("https://"):
        raise ProviderError("provider_error")
    # Fallback if base64 was not honoured: one fetch from the provider CDN, no redirects, size-capped.
    # A separate client: the API key is never sent to the CDN host.
    async with httpx.AsyncClient(timeout=30.0, transport=transport, follow_redirects=False) as cdn:
        response = await cdn.get(output)
    if response.status_code != 200 or len(response.content) > 20 * 1_048_576:
        raise ProviderError("provider_error", retryable=True)
    return response.content
