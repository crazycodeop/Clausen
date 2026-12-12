import asyncio
import contextlib

import boto3
from botocore.config import Config as BotoConfig
from botocore.exceptions import BotoCoreError, ClientError

from app.core.config import settings


def get_s3_client(*, public: bool = False):
    """Return a boto3 S3 client configured for internal or browser-facing presigned URLs."""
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
            connect_timeout=3,
            read_timeout=10,
            retries={"max_attempts": 1},
        ),
    )


def ensure_bucket_exists() -> None:
    """Create the configured S3 bucket and configure browser CORS (idempotent)."""
    client = get_s3_client()
    try:
        client.head_bucket(Bucket=settings.s3_bucket_name)
    except ClientError:
        client.create_bucket(Bucket=settings.s3_bucket_name)

    with contextlib.suppress(Exception):
        client.put_bucket_cors(
            Bucket=settings.s3_bucket_name,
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


async def check_storage_health() -> tuple[bool, str | None]:
    """Verify configured object storage bucket is reachable."""

    def _head_bucket() -> None:
        client = get_s3_client()
        client.head_bucket(Bucket=settings.s3_bucket_name)

    try:
        await asyncio.to_thread(_head_bucket)
        return True, None
    except (BotoCoreError, ClientError, Exception) as exc:
        return False, str(exc)
