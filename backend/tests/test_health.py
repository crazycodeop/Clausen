from unittest.mock import AsyncMock, patch

from httpx import AsyncClient


async def test_liveness_endpoint(api_client: AsyncClient) -> None:
    resp = await api_client.get("/api/v1/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert "capabilities" in data
    assert "ai_default_llm_provider" in data["capabilities"]


async def test_readiness_endpoint_all_healthy(api_client: AsyncClient) -> None:
    with (
        patch("app.core.health.check_database_health", AsyncMock(return_value=(True, None))),
        patch("app.core.health.check_redis_health", AsyncMock(return_value=(True, None))),
        patch("app.core.health.check_storage_health", AsyncMock(return_value=(True, None))),
    ):
        resp = await api_client.get("/api/v1/health/ready")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ready"
    assert data["checks"]["database"]["ok"] is True
    assert data["checks"]["redis"]["ok"] is True
    assert data["checks"]["storage"]["ok"] is True


async def test_readiness_endpoint_degraded_returns_503(api_client: AsyncClient) -> None:
    with (
        patch("app.core.health.check_database_health", AsyncMock(return_value=(True, None))),
        patch(
            "app.core.health.check_redis_health",
            AsyncMock(return_value=(False, "Connection refused")),
        ),
        patch("app.core.health.check_storage_health", AsyncMock(return_value=(True, None))),
    ):
        resp = await api_client.get("/api/v1/health/ready")
    assert resp.status_code == 503
    data = resp.json()
    assert data["status"] == "degraded"
    assert data["checks"]["redis"]["ok"] is False
