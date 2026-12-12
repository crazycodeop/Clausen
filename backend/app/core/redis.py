from redis.asyncio import Redis

from app.core.config import settings


def create_redis_client() -> Redis:
    """Create an async Redis client with short connection timeouts."""
    return Redis.from_url(
        settings.redis_url,
        decode_responses=True,
        socket_connect_timeout=2.0,
        socket_timeout=2.0,
    )


async def check_redis_health() -> tuple[bool, str | None]:
    """Verify Redis connectivity via PING."""
    client = create_redis_client()
    try:
        pong = await client.ping()
        return bool(pong), None
    except Exception as exc:
        return False, str(exc)
    finally:
        await client.aclose()
