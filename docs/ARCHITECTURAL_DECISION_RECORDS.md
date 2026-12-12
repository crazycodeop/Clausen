# Architectural Decision Records (ADR)

**Document Status:** Phase 0 Baseline  
**Purpose:** Tracks significant architectural decisions, evaluated alternatives, chosen solutions, and trade-offs.

---

## ADR-001: Modular Monolith over Microservices
- **Status:** Accepted
- **Context:** The platform covers 16+ functional domains (Auth, RBAC, Counterparties, Contracts, Documents, Templates, Workflows, Signatures, Renewals, Notifications, AI, Analytics).
- **Options Considered:**
  1. Polyglot or multi-service microservices (Auth service, Contract service, AI service, Document service).
  2. Single FastAPI Modular Monolith with strict module boundaries and separate worker processes.
- **Decision:** Build a **Modular Monolith** in Python/FastAPI with strict module interfaces (`router -> service -> repository`) and shared PostgreSQL ACID transactions.
- **Consequences:** Enables atomic transactional outbox writes, eliminates distributed tracing/network serialization overhead, fits free-tier single-service hosting (Render), and allows future extraction of heavy workers (AI/Document OCR) without rewriting domain logic.

---

## ADR-002: Dual-Mode Background Job Execution (Celery + PostgreSQL Outbox Drainer)
- **Status:** Accepted
- **Context:** Research verified that Render's free tier offers **no free background workers** ($7/mo minimum), and Upstash's free Redis caps at **500,000 commands/month**, which standard Celery `BRPOP` + heartbeat polling can quickly exhaust.
- **Options Considered:**
  1. Pure Celery + Redis everywhere (breaks on $0 hosting).
  2. Synchronous execution inside API requests (blocks HTTP requests, risks timeouts).
  3. **Dual-Mode Architecture:** PostgreSQL `outbox_events` & `background_jobs` as the source of truth, processed by Celery Workers/Beat in `full` mode (Docker/production) and by bounded FastAPI `BackgroundTasks` + Cloudflare Worker Cron authenticated `/internal/jobs/drain` ticks in `hosted_light` mode.
- **Decision:** Option 3.
- **Consequences:** Slightly more dispatcher boilerplate (`JobDispatcher`), but guarantees zero lost events locally and viable zero-cost cloud testing while never pretending a sleeping Render free container has guaranteed real-time background SLAs.

---

## ADR-003: Shared PostgreSQL Schema + Composite Foreign Keys + `SET LOCAL` RLS
- **Status:** Accepted
- **Context:** Strict tenant isolation is mandatory, while Neon's free tier caps projects at 1 GB and uses PgBouncer transaction pooling.
- **Options Considered:**
  1. Separate database per tenant (unmanageable on Neon free tier, heavy migration overhead).
  2. Separate schema per tenant (breaks pooled connection plan caching, slow Alembic migrations at scale).
  3. Shared tables with `organization_id`, composite `(organization_id, id)` unique/foreign keys, application-layer `TenantContext`, and PostgreSQL Row-Level Security using `SET LOCAL` (`set_config(..., true)`).
- **Decision:** Option 3.
- **Consequences:** Works cleanly with PgBouncer transaction pooling, enforces cross-tenant isolation even against developer bugs at the database constraint layer, and keeps operational complexity low.

---

## ADR-004: Separation of Contract Business Status from Approvals & Signatures
- **Status:** Accepted
- **Context:** Hardcoded linear lifecycles fail real-world legal operations where contracts bounce between Draft, Review, Negotiation, Approval, and Signing.
- **Decision:** Model `contract_statuses` and `contract_status_transitions` as configurable per-organization metadata (defaulting to permissive forward/backward transitions), strictly decoupled from `approval_requests`, `signature_requests`, and `contract_status_history`.
- **Consequences:** Legal teams can reopen contracts, move backward to draft/negotiation, or customize statuses without corrupting legal approval records or signature audit certificates.

---

## ADR-005: Separate LLM Provider & Embedding Provider Abstractions + Hybrid RAG
- **Status:** Accepted
- **Context:** Research confirmed **Groq provides ultra-fast LLM inference (and Whisper) but does NOT offer text embedding models**, and Groq's free tier enforces an **8,000 TPM sliding window**.
- **Options Considered:**
  1. Lock AI to OpenAI for both LLM and embeddings (violates free-tier goal).
  2. Run local PyTorch/`sentence-transformers` inside the backend (exceeds Render's 512 MB RAM limit).
  3. Separate `LLMProvider` (default: Groq) from `EmbeddingProvider` (pluggable external API or optional local ONNX in full Docker mode) and implement **Hybrid Search (`tsvector` + `pgvector`)** with graceful fallback to lexical search when embeddings are unavailable.
- **Decision:** Option 3.
- **Consequences:** Free-tier Groq works immediately out of the box without OOM crashes, semantic RAG works whenever an embedding provider is enabled, and repository search/Q&A degrades gracefully rather than failing.

---

## ADR-006: Presigned Direct-to-Object-Storage File Transfers
- **Status:** Accepted
- **Context:** Render free instances have 512 MB RAM and ephemeral local filesystems; contracts can include large PDFs and scanned exhibits.
- **Decision:** All document uploads and downloads use time-limited presigned URLs directly between the browser and S3-compatible storage (MinIO locally, Cloudflare R2 hosted), verified server-side via `HEAD` object inspection and SHA-256 integrity checksums.
- **Consequences:** Zero sensitive documents touch ephemeral container disk, and API RAM stays minimal during concurrent file transfers.

---

## ADR-007: Next.js (App Router, JavaScript) for SEO + Workspace Interactivity
- **Status:** Accepted *(Supersedes initial Vite + React Router SPA plan)*
- **Context:** While the initial baseline proposed Vite + React Router as an SPA, a commercial SaaS CLM platform needs strong organic search visibility (landing pages, feature pages, security/trust documentation, pricing, OpenGraph metadata, `sitemap.xml`, JSON-LD) that client-only SPAs handle poorly. Meanwhile, the JavaScript-first preference and rich client workspace stack (Tailwind CSS v4, Radix UI, TipTap, PDF.js, React Flow, TanStack Query) remain desirable.
- **Options Considered:**
  1. Vite + React Router SPA (fast dev, poor SEO without separate marketing site or complex prerendering).
  2. Next.js 16 App Router with TypeScript (adds TS compilation overhead initially).
  3. **Next.js 16 App Router with JavaScript (`jsconfig.json`)** using Server Components / SSG for `(marketing)` SEO routes and `'use client'` + `next/dynamic(..., { ssr: false })` boundaries for the `(app)` CLM workspace, PDF.js, TipTap, and React Flow.
- **Decision:** Option 3.
- **Consequences:**
  - Public routes gain full SSR/SSG HTML rendering, Next.js Metadata API, `sitemap.js`, `robots.js`, and optimal Core Web Vitals.
  - Heavy browser-only libraries (`pdfjs-dist`, TipTap, `@xyflow/react`) must always sit behind `'use client'` and `ssr: false` dynamic imports to avoid Node SSR runtime errors (`window`/`DOMMatrix`).
  - Free-tier deployment must respect Cloudflare Workers' **3 MiB gzipped bundle / 10 ms CPU** caps (via SSG + R2 cache interception in `@opennextjs/cloudflare`) or use Render standalone Node / Cloudflare Pages static export (`output: 'export'`), noting that **Vercel Hobby strictly prohibits commercial SaaS usage**.

---

## ADR-008: Envelope Encryption for Tenant Integration Credentials
- **Status:** Accepted
- **Context:** Organizations bring their own API keys for Groq/OpenAI, DocuSign/Leegality/Digio/eMudhra, Resend/Brevo, and custom webhooks.
- **Decision:** Encrypt all `integration_credentials.encrypted_payload` records at rest using AES-256-GCM with per-record random nonces and a server-side master Key Encryption Key (KEK) configured via environment secrets (`INTEGRATION_ENCRYPTION_KEY`), supporting key version tagging for future key rotation. Never return decrypted secrets in any API response.
- **Consequences:** Database dumps or read-only SQL compromises cannot expose tenant third-party API secrets.
