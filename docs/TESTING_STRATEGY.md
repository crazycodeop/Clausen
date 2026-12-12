# Testing & Quality Assurance Strategy

**Document Status:** Phase 0 Baseline  
**Mandate:** A feature is complete ONLY when its backend, database migrations, frontend UI, error handling, tenant isolation checks, and automated tests pass together.

---

## 1. Test Pyramid & Frameworks

| Layer | Tools | Scope & Execution Environment |
| :--- | :--- | :--- |
| **Backend Unit Tests** | `pytest`, `pytest-asyncio`, `respx` / `unittest.mock` | Domain services, RBAC evaluator, workflow graph validator, condition AST evaluator, AI chunker, crypto envelope |
| **Backend API & DB Integration** | `pytest`, `httpx.AsyncClient`, real PostgreSQL + `pgvector` + Redis + MinIO | End-to-end API routes, Alembic migration up/down sanity, composite FK constraints, transactional outbox, Celery tasks (eager/worker) |
| **Cross-Tenant Isolation Suite** | `pytest` (`tests/isolation/`) | Explicit Org A vs Org B verification across every module, RLS verification under non-superuser `clm_app_user`, RAG isolation |
| **Frontend Unit & Component** | `Vitest`, `React Testing Library`, `@testing-library/user-event`, `MSW` | Design system components, forms, validation errors, auth refresh interceptor, keyboard shortcuts, accessibility (`jest-axe` / ARIA roles), Next.js `next/navigation` & metadata unit checks |
| **End-to-End (E2E) Browser** | `Playwright` | Full multi-service flows against Docker Compose stack (`api`, `worker`, `postgres`, `redis`, `minio`, `mailpit`, `frontend`) |

---

## 2. Mandatory 20 End-to-End Scenarios (Section 11 Coverage)

Playwright E2E suites (`e2e/tests/`) will incrementally verify all 20 critical user journeys:

1. **Organization Registration:** New user registers organization, default statuses/categories/roles seeded automatically.
2. **Email Verification:** Verification link extracted from Mailpit SMTP API activates account; unverified login blocked.
3. **MFA Enrollment & Enforcement:** User enrolls TOTP via QR secret, logs out, logs back in -> forced through MFA challenge before workspace access; recovery code fallback tested.
4. **User Invitations:** Admin invites teammate; teammate accepts invite and joins workspace without leaking other orgs.
5. **Role & Permission Assignment:** Custom role created with restricted permissions; unauthorized UI actions hidden AND API returns `403`.
6. **Counterparty Creation:** Create counterparty with GSTIN/PAN + parent/subsidiary link + duplicate check warning.
7. **Multiple Contact Creation:** Add primary & authorized signatory contacts to counterparty and link to contracts.
8. **Contract Creation:** Create contract with custom metadata, tags, multi-counterparty links, and auto-generated contract number.
9. **Document Upload:** Direct presigned upload to MinIO, SHA-256 verification, in-browser PDF.js preview.
10. **Document Versioning:** Upload v2, view redline diff between v1 and v2, restore v1 as v3.
11. **Backward & Forward Status Transitions:** Move `Draft -> Review -> Negotiation -> Draft -> Approval -> Active -> Reopened` with audit history entries.
12. **Workflow Execution:** Build visual workflow (Trigger -> Condition -> Parallel Approval -> Action), publish, run on contract.
13. **Approval Decisions:** Sequential & parallel approvers approve, reject, and request revision; delegation tested.
14. **AI Extraction:** Trigger contract extraction (mocked/live Groq adapter), verify human-in-the-loop review drawer applies fields safely.
15. **AI Summarization & Q&A:** Summarize contract and ask question returning page-cited answer.
16. **Email Notifications:** Verify outbox delivers assignment/approval/reset emails into Mailpit with org branding.
17. **Signature Provider Sandbox:** Configure sandbox provider, send sequential signing envelope, simulate webhook completion, verify non-binding sandbox badge + archived signed PDF version.
18. **Renewal Reminders:** Trigger scheduled renewal sweep, verify in-app & email reminder created once (idempotent).
19. **Audit History:** Verify immutable audit log captures transitions, RBAC changes, downloads, and deletions.
20. **Cross-Tenant Isolation:** Automated Playwright + API verification that Org B user cannot view/mutate Org A contracts, documents, counterparties, or AI conversations.

---

## 3. CI/CD Quality Gates (GitHub Actions)

Every pull request runs:
1. Backend lint & formatting (`ruff check`, `ruff format --check`).
2. Alembic migration check (`alembic upgrade head` -> `alembic downgrade base` -> `alembic upgrade head` on ephemeral Postgres `pgvector` service).
3. Pytest unit + integration + tenant isolation suite (`coverage >= 80%` on core domain services).
4. Frontend lint (`eslint`) + `vitest run` + production `next build` (plus SEO smoke check verifying `robots.txt` & `sitemap.xml`).
5. Playwright smoke E2E suite on release/main branches.
