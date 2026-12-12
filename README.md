# PactForge CLM — Next-Generation Contract Lifecycle Management SaaS

An AI-powered, multi-tenant, provider-independent Contract Lifecycle Management platform built as a FastAPI modular monolith + Next.js App Router frontend, engineered for maximum workflow flexibility and zero-cost initial deployment.

## Architecture & Documentation

All design specifications live in [`docs/`](./docs/):
- [Product Requirements](./docs/PRODUCT_REQUIREMENTS.md)
- [System Architecture](./docs/SYSTEM_ARCHITECTURE.md)
- [Database Design](./docs/DATABASE_DESIGN.md) & [ER Diagram](./docs/ER_DIAGRAM.md)
- [Multi-Tenancy](./docs/MULTI_TENANCY.md) & [Auth/Security](./docs/AUTHENTICATION_AND_SECURITY.md)
- [UI/UX Design System](./docs/UI_UX_DESIGN_SYSTEM.md)
- [Development Roadmap](./docs/DEVELOPMENT_ROADMAP.md) & [Implementation Status](./docs/IMPLEMENTATION_STATUS.md)

## Quick Start (Local Docker Compose)

```bash
cp .env.example .env
docker compose up --build
```

Services:
- **Frontend (Next.js):** http://localhost:3000
- **Backend API (FastAPI):** http://localhost:8000/api/v1/health
- **API Docs (OpenAPI):** http://localhost:8000/docs
- **Object Storage Console (RustFS S3):** http://localhost:9001 (`minioadmin` / `minioadmin`)
- **Mailpit SMTP UI:** http://localhost:8025
- **PostgreSQL (pgvector):** `localhost:${POSTGRES_HOST_PORT:-5433}` (mapped to container port `5432`)
