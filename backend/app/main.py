from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import models as _models  # noqa: F401
from app.core.config import settings
from app.core.database import engine, wait_for_db_ready
from app.core.exceptions import register_exception_handlers
from app.core.health import router as health_router
from app.core.middleware import RequestContextMiddleware, configure_logging
from app.modules.ai.router import router as ai_router
from app.modules.auth.router import router as auth_router
from app.modules.collaboration.router import router as collaboration_router
from app.modules.contracts.intelligence import router as intelligence_router
from app.modules.contracts.router import router as contracts_router
from app.modules.counterparties.router import router as counterparties_router
from app.modules.documents.router import router as documents_router
from app.modules.integrations.router import router as integrations_router
from app.modules.notifications.router import router as notifications_router
from app.modules.organizations.router import router as organizations_router
from app.modules.outbox.drainer import router as internal_drainer_router
from app.modules.rbac.router import router as rbac_router
from app.modules.renewals.router import router as renewals_router
from app.modules.reports.router import router as reports_router
from app.modules.signatures.portal import router as signatures_portal_router
from app.modules.signatures.router import router as signatures_router
from app.modules.templates.router import router as templates_router
from app.modules.webdav.router import router as webdav_router
from app.modules.workflows.router import router as workflows_router


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Manage application startup and clean shutdown."""
    configure_logging(settings.log_level)
    await wait_for_db_ready(attempts=3)
    yield
    await engine.dispose()


def create_app() -> FastAPI:
    """Create and configure the FastAPI modular monolith application."""
    is_prod = settings.environment == "production"
    app = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        openapi_url=None if is_prod else f"{settings.api_v1_prefix}/openapi.json",
        docs_url=None if is_prod else "/docs",
        redoc_url=None if is_prod else "/redoc",
        lifespan=lifespan,
    )

    app.add_middleware(RequestContextMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=[
            "GET",
            "POST",
            "PUT",
            "PATCH",
            "DELETE",
            "OPTIONS",
            "HEAD",
            "PROPFIND",
            "LOCK",
            "UNLOCK",
            "COPY",
            "MOVE",
        ],
        allow_headers=[
            "Authorization",
            "Content-Type",
            "X-Organization-Id",
            "X-Request-Id",
            "X-Internal-Cron-Secret",
            "X-DocuSign-Signature-1",
            "Depth",
            "Timeout",
            "Lock-Token",
            "If",
            "Overwrite",
            "Destination",
        ],
        expose_headers=[
            "X-Request-Id",
            "Content-Disposition",
            "DAV",
            "Lock-Token",
            "ETag",
            "MS-Author-Via",
        ],
    )

    register_exception_handlers(app)
    app.include_router(health_router, prefix=settings.api_v1_prefix)
    app.include_router(auth_router, prefix=settings.api_v1_prefix)
    app.include_router(organizations_router, prefix=settings.api_v1_prefix)
    app.include_router(rbac_router, prefix=settings.api_v1_prefix)
    app.include_router(counterparties_router, prefix=settings.api_v1_prefix)
    app.include_router(contracts_router, prefix=settings.api_v1_prefix)
    app.include_router(intelligence_router, prefix=settings.api_v1_prefix)
    app.include_router(documents_router, prefix=settings.api_v1_prefix)
    app.include_router(templates_router, prefix=settings.api_v1_prefix)
    app.include_router(webdav_router, prefix=settings.api_v1_prefix)
    app.include_router(workflows_router, prefix=settings.api_v1_prefix)
    app.include_router(collaboration_router, prefix=settings.api_v1_prefix)
    app.include_router(notifications_router, prefix=settings.api_v1_prefix)
    app.include_router(renewals_router, prefix=settings.api_v1_prefix)
    app.include_router(integrations_router, prefix=settings.api_v1_prefix)
    app.include_router(signatures_router, prefix=settings.api_v1_prefix)
    app.include_router(signatures_portal_router, prefix=settings.api_v1_prefix)
    app.include_router(ai_router, prefix=settings.api_v1_prefix)
    app.include_router(reports_router, prefix=settings.api_v1_prefix)
    app.include_router(internal_drainer_router, prefix=settings.api_v1_prefix)

    return app


app = create_app()
