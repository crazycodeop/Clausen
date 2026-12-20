import asyncio
import contextlib
from typing import Protocol

import boto3
from botocore.config import Config as BotoConfig
from botocore.exceptions import BotoCoreError, ClientError

from app.core.config import settings


class ObjectStorageAdapter(Protocol):
    """Provider-independent persistent object storage interface."""

    def ensure_bucket(self) -> None: ...
    def put_bytes(self, key: str, data: bytes, content_type: str) -> None: ...
    def get_bytes(self, key: str) -> bytes: ...
    def delete_object(self, key: str) -> None: ...
    def presign_put(self, key: str, content_type: str, expires_in: int = 900) -> str: ...
    def presign_get(
        self, key: str, filename: str, content_type: str, expires_in: int = 300
    ) -> str: ...
    def head_bucket(self) -> None: ...


class S3StorageAdapter:
    """S3-compatible persistent object storage adapter (Railway Buckets, R2, S3, B2, RustFS)."""

    def __init__(self) -> None:
        self.bucket = settings.s3_bucket_name

    def _client(self, *, public: bool = False):
        if settings.environment == "production" and (
            not settings.s3_access_key_id or not settings.s3_secret_access_key
        ):
            raise RuntimeError(
                "Object storage credentials are required in production. "
                "Local ephemeral filesystem storage is disabled."
            )
        endpoint = (
            settings.s3_public_endpoint_url
            if public and settings.s3_public_endpoint_url
            else settings.s3_endpoint_url
        )
        return boto3.client(
            "s3",
            endpoint_url=endpoint,
            aws_access_key_id=settings.s3_access_key_id,
            aws_secret_access_key=settings.s3_secret_access_key,
            region_name=settings.s3_region,
            config=BotoConfig(
                signature_version="s3v4",
                s3={"addressing_style": "path"},
                connect_timeout=5,
                read_timeout=20,
                retries={"max_attempts": 2},
            ),
        )

    def ensure_bucket(self) -> None:
        client = self._client()
        try:
            client.head_bucket(Bucket=self.bucket)
        except ClientError:
            client.create_bucket(Bucket=self.bucket)

        with contextlib.suppress(Exception):
            client.put_bucket_cors(
                Bucket=self.bucket,
                CORSConfiguration={
                    "CORSRules": [
                        {
                            "AllowedHeaders": ["*"],
                            "AllowedMethods": ["GET", "PUT", "POST", "HEAD"],
                            "AllowedOrigins": settings.cors_origins + ["*"],
                            "ExposeHeaders": ["ETag"],
                            "MaxAgeSeconds": 3600,
                        }
                    ]
                },
            )

    def put_bytes(self, key: str, data: bytes, content_type: str) -> None:
        client = self._client()
        client.put_object(
            Bucket=self.bucket,
            Key=key,
            Body=data,
            ContentType=content_type,
        )

    def get_bytes(self, key: str) -> bytes:
        client = self._client()
        obj = client.get_object(Bucket=self.bucket, Key=key)
        return obj["Body"].read()

    def delete_object(self, key: str) -> None:
        client = self._client()
        client.delete_object(Bucket=self.bucket, Key=key)

    def presign_put(self, key: str, content_type: str, expires_in: int = 900) -> str:
        self.ensure_bucket()
        client = self._client(public=True)
        return client.generate_presigned_url(
            "put_object",
            Params={"Bucket": self.bucket, "Key": key, "ContentType": content_type},
            ExpiresIn=expires_in,
        )

    def presign_get(
        self, key: str, filename: str, content_type: str, expires_in: int = 300
    ) -> str:
        client = self._client(public=True)
        return client.generate_presigned_url(
            "get_object",
            Params={
                "Bucket": self.bucket,
                "Key": key,
                "ResponseContentDisposition": f'attachment; filename="{filename}"',
                "ResponseContentType": content_type,
            },
            ExpiresIn=expires_in,
        )

    def head_bucket(self) -> None:
        self._client().head_bucket(Bucket=self.bucket)


def get_storage_adapter() -> ObjectStorageAdapter:
    """Return configured persistent object storage adapter (never silent local disk)."""
    return S3StorageAdapter()


# Backwards-compatible helper functions used across existing services.
def get_s3_client(*, public: bool = False):
    """Return a boto3 S3 client configured for internal or browser-facing presigned URLs."""
    return S3StorageAdapter()._client(public=public)


def ensure_bucket_exists() -> None:
    """Create the configured S3 bucket and configure browser CORS (idempotent)."""
    get_storage_adapter().ensure_bucket()


async def check_storage_health() -> tuple[bool, str | None]:
    """Verify configured object storage bucket is reachable."""
    try:
        await asyncio.to_thread(get_storage_adapter().head_bucket)
        return True, None
    except (BotoCoreError, ClientError, Exception) as exc:
        return False, str(exc)
