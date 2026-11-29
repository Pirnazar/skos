"""Image upload pipeline.

1. size limit (also enforced by the body-size middleware);
2. declared MIME type must be an allowed image type;
3. the bytes are decoded by Pillow — the real format must match the declared one (no trust in extensions);
4. decompression-bomb protection (pixel limit) and dimension limits;
5. full re-encode to WebP: drops EXIF/GPS metadata and any appended/polyglot payload;
6. thumbnails; upload to S3-compatible storage; metadata row in PostgreSQL (never the binary).
"""

from __future__ import annotations

import hashlib
import io
import uuid
from datetime import UTC, datetime

from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import ValidationFailed
from app.integrations.storage import get_storage
from app.modules.media.models import MediaFile

ALLOWED = {"image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WEBP"}
MAX_SIDE_INPUT = 10_000
MAX_SIDE_STORED = 2400
RENDITIONS = {"thumb": 480, "medium": 1200}
Image.MAX_IMAGE_PIXELS = 50_000_000


def _encode_webp(image: Image.Image, max_side: int) -> tuple[bytes, int, int]:
    copy = image.copy()
    copy.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    buffer = io.BytesIO()
    copy.save(buffer, format="WEBP", quality=85, method=4)
    return buffer.getvalue(), copy.width, copy.height


def process_image(data: bytes, declared_type: str | None) -> tuple[Image.Image, str]:
    if len(data) > get_settings().max_upload_bytes:
        raise ValidationFailed("Файл слишком большой", code="file_too_large")
    if declared_type not in ALLOWED:
        raise ValidationFailed(
            "Допустимы только JPEG, PNG, WebP",
            code="unsupported_media_type",
            field_errors={"file": ["unsupported_type"]},
        )
    try:
        with Image.open(io.BytesIO(data)) as probe:
            probe.verify()  # structural check
        image = Image.open(io.BytesIO(data))
        image.load()
    except (UnidentifiedImageError, OSError, SyntaxError, Image.DecompressionBombError) as exc:
        raise ValidationFailed(
            "Файл не является корректным изображением", code="invalid_image", field_errors={"file": ["invalid_image"]}
        ) from exc
    if image.format != ALLOWED[declared_type]:
        raise ValidationFailed(
            "Тип файла не совпадает с содержимым", code="mime_mismatch", field_errors={"file": ["mime_mismatch"]}
        )
    if image.width > MAX_SIDE_INPUT or image.height > MAX_SIDE_INPUT or image.width < 50 or image.height < 50:
        raise ValidationFailed(
            "Недопустимые размеры изображения", code="invalid_dimensions", field_errors={"file": ["invalid_dimensions"]}
        )
    image = ImageOps.exif_transpose(image)  # respect camera orientation, then metadata is discarded
    image = image.convert("RGBA" if image.mode in ("RGBA", "LA", "P") else "RGB")
    return image, ALLOWED[declared_type]


async def store_image(
    session: AsyncSession,
    data: bytes,
    declared_type: str | None,
    *,
    filename: str = "",
    alt: str = "",
    folder: str = "products",
    uploaded_by: uuid.UUID | None = None,
    is_demo: bool = False,
) -> MediaFile:
    image, _ = process_image(data, declared_type)
    now = datetime.now(UTC)
    base = f"{folder}/{now:%Y/%m}/{uuid.uuid4().hex}"
    main, width, height = _encode_webp(image, MAX_SIDE_STORED)
    storage = get_storage()
    await storage.put(f"{base}.webp", main, "image/webp")
    renditions = {}
    for name, side in RENDITIONS.items():
        payload, w, h = _encode_webp(image, side)
        key = f"{base}_{name}.webp"
        await storage.put(key, payload, "image/webp")
        renditions[name] = {"key": key, "width": w, "height": h}
    media = MediaFile(
        storage_key=f"{base}.webp",
        original_filename="".join(ch for ch in filename if ch.isprintable())[:255],
        content_type="image/webp",
        size_bytes=len(main),
        width=width,
        height=height,
        checksum_sha256=hashlib.sha256(data).hexdigest(),
        renditions=renditions,
        alt=alt[:250],
        is_demo=is_demo,
        uploaded_by=uploaded_by,
    )
    session.add(media)
    await session.flush()
    return media


async def delete_media_objects(media: MediaFile) -> None:
    storage = get_storage()
    await storage.delete(media.storage_key)
    for rendition in (media.renditions or {}).values():
        await storage.delete(rendition["key"])
