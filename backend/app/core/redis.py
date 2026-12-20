from redis.asyncio import Redis

from app.core.config import settings


def create_redis_client() -> Redis | None:
    """Create an async Redis client only when Redis is enabled and configured."""
    if not settings.is_redis_configured or not settings.redis_url:
        return None
    return Redis.from_url(
        settings.redis_url,
        decode_responses=True,
        socket_connect_timeout=2.0,
        socket_timeout=2.0,
    )


async def check_redis_health() -> tuple[bool, str | None]:
    """Verify Redis connectivity via PING when enabled, or report deferred cleanly."""
    if not settings.is_redis_configured:
        return True, "deferred"
    client = create_redis_client()
    if client is None:
        return True, "deferred"
    try:
        pong = await client.ping()
        return bool(pong), None
    except Exception as exc:
        return False, str(exc)
    finally:
        await client.aclose()
