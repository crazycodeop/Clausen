import asyncio

import boto3
from botocore.config import Config as BotoConfig
from botocore.exceptions import BotoCoreError, ClientError

from app.core.config import settings


def get_s3_client():
    """Return a boto3 S3 client configured for MinIO or Cloudflare R2."""
    return boto3.client(
        "s3",
        endpoint_url=settings.s3_endpoint_url,
        aws_access_key_id=settings.s3_access_key_id,
        aws_secret_access_key=settings.s3_secret_access_key,
        region_name=settings.s3_region,
        config=BotoConfig(
            signature_version="s3v4",
            connect_timeout=2,
            read_timeout=3,
            retries={"max_attempts": 1},
        ),
    )


def ensure_bucket_exists() -> None:
    """Create the configured S3 bucket if it does not already exist (idempotent)."""
    client = get_s3_client()
    try:
        client.head_bucket(Bucket=settings.s3_bucket_name)
    except ClientError:
        client.create_bucket(Bucket=settings.s3_bucket_name)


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
