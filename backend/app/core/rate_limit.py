import time
from collections import defaultdict, deque

from app.core.config import settings
from app.core.exceptions import RateLimitError
from app.core.redis import create_redis_client

_MEMORY_WINDOWS: dict[str, deque[float]] = defaultdict(deque)


async def check_rate_limit(
    key: str,
    *,
    limit: int,
    window_seconds: int,
    message: str = "Too many requests. Please try again later.",
) -> None:
    """Enforce a sliding-window rate limit via optional Redis or single-process fallback.

    Note: When Redis is deferred (e.g. Railway Free single-replica mode), the in-process
    window protects a single instance without requiring a Redis service. For multi-replica
    deployments, enable REDIS_ENABLED=true and configure REDIS_URL.
    """
    now = time.time()
    cutoff = now - window_seconds

    if settings.is_redis_configured:
        redis_key = f"rl:{key}"
        try:
            client = create_redis_client()
            if client is not None:
                try:
                    pipe = client.pipeline()
                    pipe.zremrangebyscore(redis_key, 0, cutoff)
                    pipe.zcard(redis_key)
                    pipe.zadd(redis_key, {f"{now}:{time.monotonic_ns()}": now})
                    pipe.expire(redis_key, window_seconds)
                    results = await pipe.execute()
                    current_count = int(results[1])
                    if current_count >= limit:
                        raise RateLimitError(message)
                    return
                finally:
                    await client.aclose()
        except RateLimitError:
            raise
        except Exception:
            # Graceful fallback when Redis is temporarily unreachable
            pass

    bucket = _MEMORY_WINDOWS[key]
    while bucket and bucket[0] <= cutoff:
        bucket.popleft()
    if len(bucket) >= limit:
        raise RateLimitError(message)
    bucket.append(now)


def reset_memory_rate_limits() -> None:
    """Clear in-memory fallback buckets (used in tests)."""
    _MEMORY_WINDOWS.clear()
