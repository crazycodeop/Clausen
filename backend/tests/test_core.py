from fastapi import APIRouter
from httpx import ASGITransport, AsyncClient
from pydantic import BaseModel

from app.core.config import Settings
from app.core.exceptions import NotFoundError
from app.core.middleware import redact_sensitive_fields
from app.main import create_app


def test_settings_runtime_mode_celery_flag() -> None:
    full = Settings(runtime_mode="full")
    light = Settings(runtime_mode="hosted_light")
    assert full.is_celery_enabled is True
    assert light.is_celery_enabled is False


def test_log_redaction_scrubs_secrets() -> None:
    payload = {
        "method": "POST",
        "password": "super-secret-password",
        "api_key": "gsk_12345",
        "authorization": "Bearer abc",
        "safe_field": "visible",
    }
    cleaned = redact_sensitive_fields(None, "info", payload)
    assert cleaned["password"] == "[REDACTED]"
    assert cleaned["api_key"] == "[REDACTED]"
    assert cleaned["authorization"] == "[REDACTED]"
    assert cleaned["safe_field"] == "visible"


async def test_security_headers_and_request_id_propagation(api_client: AsyncClient) -> None:
    resp = await api_client.get("/api/v1/health", headers={"X-Request-Id": "req-test-123"})
    assert resp.status_code == 200
    assert resp.headers["X-Request-Id"] == "req-test-123"
    assert resp.headers["X-Content-Type-Options"] == "nosniff"
    assert resp.headers["X-Frame-Options"] == "DENY"


async def test_structured_app_error_and_validation_error() -> None:
    app = create_app()
    test_router = APIRouter()

    class SampleBody(BaseModel):
        count: int

    @test_router.get("/boom")
    async def boom():
        raise NotFoundError("Contract not found", code="CONTRACT_NOT_FOUND")

    @test_router.post("/validate")
    async def validate(body: SampleBody):
        return body

    app.include_router(test_router)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r1 = await client.get("/boom")
        assert r1.status_code == 404
        body1 = r1.json()
        assert body1["error"]["code"] == "CONTRACT_NOT_FOUND"
        assert body1["error"]["message"] == "Contract not found"
        assert body1["error"]["request_id"]

        r2 = await client.post("/validate", json={"count": "not-an-int"})
        assert r2.status_code == 422
        body2 = r2.json()
        assert body2["error"]["code"] == "VALIDATION_ERROR"
        assert len(body2["error"]["details"]) == 1
