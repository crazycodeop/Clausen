from collections.abc import AsyncIterator

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.database import engine
from app.core.rate_limit import reset_memory_rate_limits
from app.main import create_app


@pytest.fixture
async def api_client() -> AsyncIterator[AsyncClient]:
    """Provide an HTTPX AsyncClient wired directly to the FastAPI app."""
    reset_memory_rate_limits()
    app = create_app()
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://testserver",
    ) as client:
        yield client
    await engine.dispose()
