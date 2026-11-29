"""Local provider for development, tests and demos without a key.

It does not imitate AI. The "result" is the customer photo desaturated and washed out, the catalog image of the
garment beside it and a band reading "MOCK — NOT AI". Nobody can mistake it for a real try-on.
"""

from __future__ import annotations

import io
import uuid

from PIL import Image, ImageDraw, ImageFont, ImageOps

from app.modules.wardrobe.providers.base import ProviderError, ProviderStatus, TryOnInput

GRAPHITE = (36, 39, 37)
MILK = (246, 245, 240)


def render_mock_result(model_image: bytes, garment_image: bytes) -> bytes:
    with Image.open(io.BytesIO(model_image)) as person_src, Image.open(io.BytesIO(garment_image)) as garment_src:
        person = ImageOps.grayscale(person_src).convert("RGB")
        person.thumbnail((1024, 1024))
        washed = Image.blend(person, Image.new("RGB", person.size, MILK), 0.55)
        canvas = washed.copy()
        draw = ImageDraw.Draw(canvas)
        band = max(28, canvas.height // 14)
        font = ImageFont.load_default(size=max(12, min(band // 2, canvas.width // 20)))
        for top in (0, canvas.height - band):
            draw.rectangle([0, top, canvas.width, top + band], fill=GRAPHITE)
            draw.text((12, top + band // 4), "SKOS MOCK RESULT - NOT AI", fill=MILK, font=font)
        garment = garment_src.convert("RGB")
        side = max(64, canvas.width // 3)
        garment.thumbnail((side, side))
        x, y = canvas.width - garment.width - 16, canvas.height - band - garment.height - 16
        draw.rectangle([x - 6, y - 6, x + garment.width + 6, y + garment.height + 6], fill=MILK, outline=GRAPHITE)
        canvas.paste(garment, (x, y))
        out = io.BytesIO()
        canvas.save(out, format="JPEG", quality=85)
        return out.getvalue()


class MockTryOnProvider:
    name = "mock"
    is_demo = True

    def __init__(self, *, outcome: str = "completed", running_polls: int = 1) -> None:
        # outcome: "completed" | "failed:<error_code>" | "submit_error:<error_code>"
        self.outcome = outcome
        self.running_polls = running_polls
        self._jobs: dict[str, tuple[TryOnInput, int]] = {}

    def unavailable_reason(self) -> str | None:
        return None

    async def submit(self, request: TryOnInput) -> str:
        if self.outcome.startswith("submit_error:"):
            code = self.outcome.split(":", 1)[1]
            raise ProviderError(code, retryable=code in ("provider_unavailable", "provider_rate_limited"))
        job_id = f"mock_{uuid.uuid4().hex}"
        self._jobs[job_id] = (request, 0)
        return job_id

    async def status(self, provider_job_id: str) -> ProviderStatus:
        if provider_job_id not in self._jobs:
            raise ProviderError("provider_error")
        request, polls = self._jobs[provider_job_id]
        if polls < self.running_polls:
            self._jobs[provider_job_id] = (request, polls + 1)
            return ProviderStatus(state="running")
        self._jobs.pop(provider_job_id, None)
        if self.outcome.startswith("failed:"):
            return ProviderStatus(state="failed", error_code=self.outcome.split(":", 1)[1])
        return ProviderStatus(
            state="completed", image=render_mock_result(request.model_image, request.garment_image), credits_used=0
        )
