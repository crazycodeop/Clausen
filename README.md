# Clausen — Enterprise Contract Lifecycle Management

An AI-powered, dedicated-client, provider-independent Contract Lifecycle Management platform built as a FastAPI modular monolith + Next.js App Router frontend, featuring contract-scoped RAG (Groq LLM + pgvector), DocuSign JWT auto-refresh, Stamp Paper auto-merge, multi-channel collaboration, obligations tracking, risk assessment, clause intelligence, redline review, and dynamic XLSX/PDF/CSV reporting.

## Key Capabilities

- **Contract Lifecycle & Documents**: Template-based drafting, WebDAV Word/Writer editing, canonical LibreOffice PDF rendering, automatic Stamp Paper Page-1 merging, immutable version history, and **Compare Versions**.
- **AI Contract Assistant (Talk to Contract)**: Contract-scoped `pgvector` HNSW + `tsvector` hybrid RAG with Groq LLM, prompt-injection delimiters, version/supporting-docs scope, XSS-safe Markdown rendering, author/timestamp labels, copy button, and clickable citations.
- **Discussion & Collaboration**: Strictly isolated **Internal Only**, **External (Shared)**, and version-anchored **Document Comments** with threads, `@mentions`, reactions, search, and in-app notification bell alerts.
- **Intelligence & Review**: AI-suggested **Obligations** (`pending_review`, never invents due dates), **Risk Assessment** & **Clause Standards** comparison, **Redline Review** for counterparty revisions, and cycle-checked **Contract Relationships**.
- **Execution & Reports**: Sequential embedded **DocuSign** signing with **JWT Grant auto-refresh**, strict email **OTP gate** before viewing/signing, 5-minute post-sign countdown, and code-driven **XLSX** (`openpyxl`), **PDF** (ReportLab), and **CSV** exports.
- **Admin & Security**: Dedicated single-client mode (public signup disabled), Admin-only **Team / Roles / Integrations** tabs in **Profile & Settings**, dynamic DB-driven role editing, Welcome + 24h Set Password links, Change Password, and optional per-user **TOTP 2FA**.

## Architecture & Documentation

All design specifications live in [`docs/`](./docs/):
- [Product Requirements](./docs/PRODUCT_REQUIREMENTS.md)
- [System Architecture](./docs/SYSTEM_ARCHITECTURE.md)
- [Database Design](./docs/DATABASE_DESIGN.md) & [ER Diagram](./docs/ER_DIAGRAM.md)
- [Multi-Tenancy](./docs/MULTI_TENANCY.md) & [Auth/Security](./docs/AUTHENTICATION_AND_SECURITY.md)
- [Design System (Live — Stitch + Ant Design 6)](./docs/DESIGN_SYSTEM.md)
- [UI/UX Design System (Phase 0 Archive)](./docs/UI_UX_DESIGN_SYSTEM.md)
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
