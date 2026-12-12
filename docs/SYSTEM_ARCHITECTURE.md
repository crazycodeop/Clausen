# System Architecture

**Document Status:** Phase 0 Baseline  
**Architectural Style:** Multi-Tenant Modular Monolith with Async Outbox & Pluggable Integration Adapters.

---

## 1. High-Level Architecture

The platform separates presentation, API orchestration, asynchronous processing, state persistence, object storage, and external providers while keeping local Docker development and zero-cost cloud deployment structurally aligned.

```mermaid
flowchart TB
    User["Web Browser (Next.js App Router + PDF.js + TipTap)"]
    NextHost["Next.js Frontend Host\n(Cloudflare Workers OpenNext / Pages / Render)"]
    CFWorker["Cloudflare Worker Cron (Scheduled Triggers)"]

    subgraph Backend["Backend Modular Monolith (FastAPI)"]
        API["API Layer (Routes, Auth, RBAC, Validation)"]
        Services["Domain Services (Contracts, Workflows, Docs, AI, etc.)"]
        Repos["Tenant-Scoped Repositories (SQLAlchemy 2.0)"]
        Adapters["Integration Adapters (AI, Storage, Email, Signatures)"]
        Outbox["Transactional Outbox & Job Dispatcher"]
    end

    subgraph Workers["Async Execution Layer"]
        Celery["Celery Workers & Beat (Docker / Production)"]
        LightDrainer["Internal Job Drainer Endpoint (Free Hosted Mode)"]
    end

    subgraph Data["Persistence & Caching"]
        PG[("PostgreSQL 16+ & pgvector\n(Neon Hosted / Docker Local)\nRLS + Composite FKs")]
        Redis[("Redis 7\n(Upstash Hosted / Docker Local)\nRate Limits, Locks, Broker")]
        Obj[("S3 Object Storage\n(Cloudflare R2 / MinIO Local)\nImmutable Document Binaries")]
    end

    subgraph External["External Providers (Org-Configured or Platform Default)"]
        Groq["AI Providers (Groq / OpenAI-compat / Embeddings)"]
        Email["Email Providers (Resend / Brevo / SMTP)"]
        Sign["Signature Providers (DocuSign / Leegality / Digio / eMudhra)"]
        OAuth["Identity Providers (Google OAuth)"]
    end

    User -->|"SSR/SSG SEO & App Assets"| NextHost
    NextHost -->|"Optional SSR / BFF Proxy"| API
    User -->|"REST JSON + Presigned URL Flow"| API
    User <-->|"Direct Presigned PUT / GET"| Obj
    CFWorker -->|"Authenticated Cron Tick"| LightDrainer

    API --> Services
    Services --> Repos
    Services --> Adapters
    Services --> Outbox
    Repos --> PG
    API --> Redis
    Outbox --> PG
    Outbox -->|"Enqueue (Celery Mode)"| Redis
    Celery -->|"Consume Tasks"| Redis
    Celery --> Services
    LightDrainer --> Services

    Adapters --> Obj
    Adapters --> Groq
    Adapters --> Email
    Adapters --> Sign
    API --> OAuth
```

---

## 2. Backend Modular Monolith Structure

Every module inside `backend/app/modules/` follows a strict layered layout so route handlers remain thin and business rules stay testable without HTTP overhead:

```text
backend/
  app/
    core/
      config.py             # Pydantic Settings (env validation, runtime capabilities)
      database.py           # Async & Sync SQLAlchemy engines, session/transaction context, RLS setter
      security.py           # Argon2id, JWT, TOTP, AES-256-GCM envelope encryption
      redis.py              # Redis client, rate limiter, distributed locks
      exceptions.py         # Domain exceptions mapped cleanly to RFC 7807 / structured JSON errors
      middleware.py         # Request ID, security headers, structured JSON logging, tenant context
      dependencies.py       # Auth, active org membership, centralized RBAC dependencies
      pagination.py         # Cursor & offset pagination helpers
    modules/
      organizations/        # Orgs, departments, settings, invitations, storage quota tracking
      authentication/       # Login, signup, verify email, password reset, OAuth, MFA, sessions
      users/                # User profile, preferences
      roles/                # Custom & system roles
      permissions/          # Permission catalog, role grants, resource-level ACLs, evaluator
      counterparties/       # Counterparty orgs, hierarchy, POCs, duplicate detection, KYC docs
      contracts/            # Contracts, categories, flexible statuses/transitions, parties, tags
      documents/            # Independent doc engine, versions, comments, annotations, OCR/indexing
      templates/            # Template authoring, DOCX/PDF generation, versioning
      clauses/              # Reusable clause library & versions
      workflows/            # Visual workflow graph definitions, versioning, execution engine
      approvals/            # Sequential/parallel/conditional approval requests & decisions
      collaboration/        # Contract comments, mentions, action items, external review links
      signatures/           # Provider-neutral e-signature orchestration & webhook reconciliation
      renewals/             # Renewal tracking, schedules, reminder evaluation
      obligations/          # Obligation tracking, assignments, evidence, overdue escalation
      notifications/        # In-app notifications, preferences, transactional outbox dispatcher
      integrations/         # Encrypted credentials registry, connection testing, logs, webhooks
      ai/                   # Prompt registry, chunking/RAG, extraction, playbooks, assistant, usage
      analytics/            # Portfolio aggregations, cycle times, trends
      reports/              # Saved filters, CSV/XLSX/PDF export jobs
      audit_logs/           # Immutable append-only audit trail
    integrations/
      storage/              # S3Boto3Adapter (MinIO & Cloudflare R2)
      email/                # ResendAdapter, BrevoAdapter, SMTPAdapter
      signatures/           # DocuSignAdapter, LeegalityAdapter, DigioAdapter, eMudhraAdapter, SandboxAdapter
      ai_providers/         # GroqLLMAdapter, OpenAICompatibleLLMAdapter, EmbeddingAdapters
    tasks/
      celery_app.py         # Celery configuration & queues
      registry.py           # Unified task handlers callable from both Celery and DB Job Drainer
      document_tasks.py     # Text extraction, OCR, chunking
      ai_tasks.py           # Extraction, summarization, embedding, playbook evaluation
      notification_tasks.py # Outbox email & webhook delivery
      renewal_tasks.py      # Scheduled expiry, renewal, and obligation overdue checks
      report_tasks.py       # Async export generation
    utils/
    main.py
  migrations/               # Alembic migrations
  tests/
```

### Module Dependency Rules
1. **Routes (`router.py`)** call **Services (`service.py`)** using **Pydantic Schemas (`schemas.py`)**. Route handlers NEVER run raw SQLAlchemy queries.
2. **Services (`service.py`)** enforce business invariants, emit `AuditLog` entries, emit `OutboxEvent` entries inside the same DB transaction, and call **Repositories (`repository.py`)**.
3. **Repositories (`repository.py`)** ALWAYS accept `TenantContext` (`organization_id`, `user_id`) and ensure every query is scoped to `organization_id`.
4. **Cross-module communication** happens via explicit Service interfaces or Transactional Outbox events—never by directly importing another module's internal repository or mutating another module's tables directly.
5. **`documents` and `notifications` and `audit_logs` are core horizontal modules**: contracts, counterparties, templates, and obligations attach to `documents` via a clean `document_links` or nullable typed reference without duplicating upload/versioning code.

---

## 3. Frontend Architecture

```text
frontend/
  src/
    app/
      layout.jsx            # Root layout (Geist/Inter fonts, metadataBase, Theme/Query providers)
      sitemap.js            # Dynamic/static XML sitemap for SEO
      robots.js             # Crawler rules (allow marketing, disallow /app/ & /auth/)
      (marketing)/          # Server-rendered SEO pages (Landing, Features, Security, Pricing)
      (auth)/               # Login, Register, VerifyEmail, ForgotPassword, ResetPassword, MfaChallenge
      (app)/                # Authenticated CLM workspace (AppShell + client boundaries)
        dashboard/
        contracts/
        documents/
        counterparties/
        templates/
        workflows/
        approvals/
        signatures/
        renewals/
        obligations/
        ai/
        reports/
        integrations/
        settings/
      external-review/      # Token-scoped counterparty external review view
    components/
      ui/                   # Design system primitives (Button, Input, Badge, Dialog, Table, Command, Toast...)
      layout/               # AppShell, CollapsibleSidebar, TopBar, Breadcrumbs, SplitPane
      shared/               # DataTable, FilterBar, EmptyState, Skeletons, ConfirmModal, FileDropzone
      marketing/            # SEO landing sections, structured JSON-LD helpers
    services/               # Fetch/Axios API client with refresh-token single-flight interceptor
    hooks/                  # TanStack Query hooks (`useContracts`, `useAuth`, `useKeyboardShortcuts`, etc.)
    context/                # AuthContext, WorkspaceContext, ThemeContext, CommandPaletteContext
    utils/                  # Formatters (currency, dates), permission checkers, constants
  next.config.mjs           # Image optimization, security headers, API rewrite/CORS config
  jsconfig.json             # `@/*` path aliases for JavaScript imports
```

---

## 4. Critical Request & Data Flows

### 4.1 Direct-to-Object-Storage Document Upload Flow
```mermaid
sequenceDiagram
    participant UI as Browser
    participant API as FastAPI API
    participant DB as PostgreSQL
    participant S3 as MinIO / Cloudflare R2
    participant Worker as Job Worker / Drainer

    UI->>API: POST /api/v1/documents/upload-intent (filename, mime, size, sha256)
    API->>API: Validate RBAC, MIME allowlist, size & org storage quota
    API->>DB: Insert document + document_version (status='pending_upload')
    API->>S3: Generate presigned PUT URL (15 min TTL, exact content-length & key)
    API-->>UI: Return {document_id, version_id, upload_url, storage_key}
    UI->>S3: HTTP PUT binary directly to S3/R2
    S3-->>UI: 200 OK (ETag)
    UI->>API: POST /api/v1/documents/{id}/versions/{vid}/finalize
    API->>S3: HEAD object (verify exists, byte size, checksum/ETag)
    API->>DB: Update version status='uploaded', increment org.storage_used_bytes, insert background_job('process_document')
    API-->>UI: 200 OK (DocumentVersion metadata)
    Worker->>S3: Stream object for text/OCR extraction
    Worker->>DB: Save extracted_text, tsvector, chunks, enqueue AI/embedding jobs
```

### 4.2 Transactional Outbox Flow (Notifications & Webhooks)
1. Within a single PostgreSQL transaction, the domain service writes the business change (e.g., `approval_request` created), an `audit_log` entry, and an `outbox_event` row (`status='pending'`).
2. After commit, the `JobDispatcher` triggers the worker (`celery.delay` or `BackgroundTasks`/cron drain).
3. The worker claims pending outbox rows with `SELECT ... FOR UPDATE SKIP LOCKED`, dispatches via the target adapter (in-app DB notification, Resend/Brevo email, or signed outbound webhook), and updates `outbox_events` + `email_logs`/`webhook_deliveries`.
4. Transient failures increment `retry_count` and compute exponential backoff `next_attempt_at`. Permanent failures (e.g., 4xx invalid recipient) move to `dead_letter` and trigger an `integration_failure` in-app alert to org admins.

---

## 5. Runtime Mode Matrix

| Capability | Local Docker Compose (`MODE=full`) | Zero-Cost Hosted (`MODE=hosted_light`) |
| :--- | :--- | :--- |
| **API Server** | Uvicorn / FastAPI | Render Free Web Service (512 MB RAM) |
| **Database** | Local PostgreSQL 16 + `pgvector` | Neon Free PostgreSQL + `pgvector` |
| **Cache / Locks** | Local Redis 7 | Upstash Redis Free (TLS) |
| **Object Storage** | Local MinIO | Cloudflare R2 Free |
| **Async Execution** | Celery Workers + Celery Beat | FastAPI `BackgroundTasks` + DB `background_jobs` drained by CF Worker Cron |
| **OCR & DOCX->PDF** | Enabled (Tesseract + LibreOffice in worker container) | Size-capped or deferred (`CAPABILITY_HEAVY_DOC_PROCESSING=false` on 512 MB container) |
| **AI Embeddings** | Configured API provider or local `fastembed` | External Embedding API + PostgreSQL `tsvector` hybrid fallback |
