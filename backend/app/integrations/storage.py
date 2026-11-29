"""S3-compatible object storage (MinIO locally; a Russian-hosted S3 such as Yandex Object Storage /
Selectel / VK Cloud in production). Memory backend exists only for automated tests.

Two buckets: the media bucket is public-read (product images); the private bucket holds customer try-on photos
and results, is never readable anonymously and is served only through short-lived signed links of the API.
"""

from __future__ import annotations

import asyncio
from functools import lru_cache
from typing import Protocol

from app.core.config import get_settings


class Storage(Protocol):
    async def put(self, key: str, data: bytes, content_type: str) -> None: ...

    async def delete(self, key: str) -> None: ...

    async def ping(self) -> bool: ...


class PrivateStorage(Protocol):
    async def put_private(self, key: str, data: bytes, content_type: str) -> None: ...

    async def get_private(self, key: str) -> bytes | None: ...

    async def delete_private(self, key: str) -> None: ...

    async def get_public(self, key: str) -> bytes | None: ...

    def private_configured(self) -> bool: ...


class S3Storage:
    def __init__(self) -> None:
        import boto3
        from botocore.config import Config

        s = get_settings()
        self.bucket = s.s3_bucket
        self.private_bucket = s.s3_private_bucket
        self._private_ready = False
        self.client = boto3.client(
            "s3",
            endpoint_url=s.s3_endpoint_url or None,
            region_name=s.s3_region,
            aws_access_key_id=s.s3_access_key,
            aws_secret_access_key=s.s3_secret_key,
            config=Config(signature_version="s3v4", retries={"max_attempts": 3}, s3={"addressing_style": "path"}),
        )

    async def put(self, key: str, data: bytes, content_type: str) -> None:
        await asyncio.to_thread(
            self.client.put_object,
            Bucket=self.bucket,
            Key=key,
            Body=data,
            ContentType=content_type,
            CacheControl="public, max-age=31536000, immutable",
        )

    async def delete(self, key: str) -> None:
        await asyncio.to_thread(self.client.delete_object, Bucket=self.bucket, Key=key)

    async def ping(self) -> bool:
        try:
            await asyncio.to_thread(self.client.head_bucket, Bucket=self.bucket)
            return True
        except Exception:
            return False

    # ── Private bucket ──────────────────────────────────────────────────────

    def private_configured(self) -> bool:
        return bool(self.private_bucket) and self.private_bucket != self.bucket

    def _ensure_private_bucket(self) -> None:
        if self._private_ready:
            return
        from botocore.exceptions import ClientError

        try:
            self.client.head_bucket(Bucket=self.private_bucket)
        except ClientError:
            # Created without any bucket policy, i.e. private. In production create it in the provider console.
            self.client.create_bucket(Bucket=self.private_bucket)
        self._private_ready = True

    async def put_private(self, key: str, data: bytes, content_type: str) -> None:
        await asyncio.to_thread(self._ensure_private_bucket)
        await asyncio.to_thread(
            self.client.put_object,
            Bucket=self.private_bucket,
            Key=key,
            Body=data,
            ContentType=content_type,
            CacheControl="private, no-store",
        )

    async def get_private(self, key: str) -> bytes | None:
        return await self._get(self.private_bucket, key)

    async def delete_private(self, key: str) -> None:
        await asyncio.to_thread(self.client.delete_object, Bucket=self.private_bucket, Key=key)

    async def get_public(self, key: str) -> bytes | None:
        return await self._get(self.bucket, key)

    async def _get(self, bucket: str, key: str) -> bytes | None:
        from botocore.exceptions import ClientError

        try:
            response = await asyncio.to_thread(self.client.get_object, Bucket=bucket, Key=key)
            return await asyncio.to_thread(response["Body"].read)
        except ClientError:
            return None


class MemoryStorage:
    def __init__(self) -> None:
        self.objects: dict[str, tuple[bytes, str]] = {}
        self.private: dict[str, tuple[bytes, str]] = {}

    async def put(self, key: str, data: bytes, content_type: str) -> None:
        self.objects[key] = (data, content_type)

    async def delete(self, key: str) -> None:
        self.objects.pop(key, None)

    async def ping(self) -> bool:
        return True

    def private_configured(self) -> bool:
        return True

    async def put_private(self, key: str, data: bytes, content_type: str) -> None:
        self.private[key] = (data, content_type)

    async def get_private(self, key: str) -> bytes | None:
        item = self.private.get(key)
        return item[0] if item else None

    async def delete_private(self, key: str) -> None:
        self.private.pop(key, None)

    async def get_public(self, key: str) -> bytes | None:
        item = self.objects.get(key)
        return item[0] if item else None


@lru_cache
def get_storage() -> S3Storage | MemoryStorage:
    return MemoryStorage() if get_settings().storage_backend == "memory" else S3Storage()
