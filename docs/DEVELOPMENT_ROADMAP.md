# Development Roadmap & Implementation Milestones

**Document Status:** Phase 0 Baseline  
**Approach:** Incremental vertical slices. Each phase delivers database migrations, backend services/API, frontend UI, automated tests, docs updates (`IMPLEMENTATION_STATUS.md`), and a clean Git commit.

---

## Phase Overview (Phases 0 – 14)

| Phase | Milestone Name | Key Deliverables |
| :--- | :--- | :--- |
| **Phase 0** | **Research & Technical Planning** *(Current)* | Verified free-tier research, system architecture, complete DB design & ER diagram, UI design system, all 18 docs in `docs/`. |
| **Phase 1** | **Design System & App Foundation** | Docker Compose (`postgres+pgvector`, `redis`, `minio`, `mailpit`, `api`, `worker`, `frontend`), FastAPI core (`config`, `database`, `exceptions`, `health`), Alembic setup, Next.js 16 (JS, App Router) + Tailwind v4 + Radix UI design system, SEO marketing shell + AppShell, Light/Dark themes, `Ctrl+K` shell. |
| **Phase 2** | **Authentication, MFA & Organizations** | Argon2id auth, email verification, password reset, JWT + rotating refresh tokens, Google OAuth PKCE, TOTP MFA + recovery codes, session/device history, Org registration, workspaces, departments, invitations, Mailpit outbox emails. |
| **Phase 3** | **RBAC & Multi-Tenant Isolation** | Permission catalog, custom roles, department-scoped & resource-level ACLs, `PermissionEvaluator`, PostgreSQL `SET LOCAL` RLS policies + `clm_app_user` runtime role, cross-tenant isolation test suite. |
| **Phase 4** | **Counterparty CRM** | Counterparties, parent/subsidiary hierarchy, unlimited contacts/POCs, duplicate detection (`pg_trgm` + tax IDs), counterparty documents, CRM UI. |
| **Phase 5** | **Contract Management & Flexible Lifecycle** | Categories, configurable statuses & optional transitions, forward/backward/reopen transitions, multi-party/contact links, parent-child relationships, renewals/amendments/termination/archival, Contract Table & Detail Workspace UI. |
| **Phase 6** | **Document Storage & Processing** | Presigned MinIO/R2 upload/download, multipart support, immutable versioning, side-by-side redline diff, restore, `PDF.js` viewer, annotations/comments, `pypdf`/Tesseract OCR, full-text indexing. |
| **Phase 7** | **Templates & Clause Library** | Reusable versioned Clause Library, TipTap + `.docx` (`docxtpl`) template builder, live preview, DOCX & PDF generation into contract documents. |
| **Phase 8** | **Workflow Engine & Collaboration** | Visual React Flow builder, immutable workflow versioning, sequential/parallel/conditional approvals, escalations/delegation, threaded comments, `@mentions`, action items, external review links. |
| **Phase 9** | **Notifications, Renewals & Obligations** | Transactional outbox, Resend/Brevo email failover, notification preferences & center, renewal schedule sweeps, obligation tracking with evidence attachments. |
| **Phase 10** | **Integration Engine & Digital Signatures** | Encrypted credential vault (AES-256-GCM), connection testing, integration logs, outbound webhooks, provider-neutral Signature Engine + Sandbox + DocuSign/Leegality/Digio/eMudhra adapters + signed webhooks. |
| **Phase 11** | **AI Contract Intelligence & RAG** | Groq & OpenAI-compat LLM adapters, pluggable Embeddings, token-budgeted chunking, Hybrid `pgvector` + `tsvector` RAG, extraction with human verification, drafting/rewriting, AI Assistant panel, AI Playbooks. |
| **Phase 12** | **Analytics, Search & Reporting** | Portfolio dashboard KPIs, department/counterparty/value trends, turnaround metrics, global `Ctrl+K` unified search, saved filters, CSV/XLSX/PDF exports. |
| **Phase 13** | **Security & Performance Testing** | Full 20-scenario Playwright E2E suite, cross-tenant penetration checks, rate-limit & quota exhaustion stress tests, 512 MB memory profiling. |
| **Phase 14** | **Deployment & Production Readiness** | Cloudflare Workers (`@opennextjs/cloudflare` / Pages), Render Web, Neon PostgreSQL, Cloudflare R2, Upstash Redis, Cloudflare Worker Cron setup, CI/CD pipelines, SEO verification, runbooks. |
