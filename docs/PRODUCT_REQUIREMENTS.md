# Product Requirements Document (PRD)

**Product Name (Working Title):** PactForge CLM (or Configurable Enterprise CLM SaaS)  
**Document Status:** Phase 0 Baseline  
**Target Market:** Legal teams, procurement, finance, sales operations, and growing businesses needing configurable Contract Lifecycle Management.  
**Product Benchmark Reference:** Feature breadth comparable to modern CLM platforms such as [Legistify](https://www.legistify.com/), engineered for maximum workflow flexibility and modern productivity UX.

---

## 1. Executive Summary & Guiding Principle

Modern businesses operate across diverse contract workflows—sales MSAs, NDAs, vendor agreements, employment contracts, leases, and regulatory renewals. Rigid CLM software forces legal and business teams into inflexible pipelines that mirror neither real-world negotiation loops nor cross-departmental handoffs.

**Guiding Principle:**
> *"Provide capabilities, not restrictions. Let organizations decide how they want to manage their contracts."*

This platform is an **AI-powered, multi-tenant, provider-independent Contract Lifecycle Management SaaS** engineered around ten mandatory pillars:
1. Maximum workflow flexibility (forward, backward, reopen, custom statuses, optional automation).
2. Strong security and cryptographic/relational tenant isolation.
3. Configurable business processes (RBAC, statuses, transitions, playbooks, workflows).
4. AI integrated throughout drafting, extraction, review, playbooks, and repository Q&A.
5. Provider-independent integrations (AI, e-signature, storage, email, OAuth, webhooks).
6. Independent, versioned document management with OCR, redlining, and checksum integrity.
7. Premium productivity UX (inspired by Linear, Stripe, Notion, Raycast—calm, fast, keyboard-first).
8. Modular monolith architecture with clean domain boundaries.
9. Extensive automated testing (unit, integration, isolation, frontend, E2E).
10. Zero-cost initial infrastructure compatibility with local-first Docker parity.

---

## 2. Target Personas

| Persona | Primary Goals | Key Modules Used |
| :--- | :--- | :--- |
| **Organization Owner / Admin** | Workspace setup, security policies, SSO/OAuth, RBAC roles, billing/storage quotas, integrations | Organizations, Auth & MFA, RBAC, Integrations, Audit Logs |
| **Legal Counsel / Legal Ops** | Redlining, playbook risk checks, clause library, templates, custom lifecycles, obligations | Contracts, Documents, Templates, Clauses, AI Playbooks, Approvals |
| **Procurement / Sales Ops** | Counterparty onboarding, fast NDA/MSA drafting, approval routing, e-signature tracking | Counterparties CRM, Contracts, Workflows, Signatures |
| **Finance / Compliance** | Contract value analytics, renewal alerts, obligation evidence, audit history, exports | Renewals, Obligations, Analytics, Reports, Audit Logs |
| **External Counterparty / Signatory** | Reviewing shared versions, responding to comments/negotiation, executing signatures | External Collaboration Links, Digital Signatures |

---

## 3. Functional Requirements by Module

### 3.1 Organization Management (`organizations`)
- Organization registration, profile management (legal name, industry, timezone, currency, logo/branding), and slug/workspace routing.
- Support for users belonging to **multiple organization workspaces** with explicit active-workspace switching.
- Departments & teams hierarchy, organization member directory, and expiring email-based invitations.
- Organization-level settings: contract numbering formats (e.g., `CON-{YYYY}-{SEQ}`), default currency, storage usage tracking (`storage_used_bytes` vs quota), retention rules, and organization-level activity history.
- Organization-scoped AI provider configs, signature provider configs, email branding, and integrations.

### 3.2 Authentication & Security (`authentication`, `users`)
- Email/password registration and login with **Argon2id** password hashing.
- Mandatory email verification flow, forgot-password, and single-use expiring password reset tokens.
- Short-lived JWT access tokens + opaque **rotating refresh tokens** with reuse detection (revoking token family on replay).
- **Google OAuth 2.0 / OIDC** login and account linking.
- **Real Multi-Factor Authentication (MFA)**:
  - TOTP authenticator app enrollment via QR code (`otpauth://` URI).
  - Pre-auth MFA challenge step during login (issuing a short-lived MFA challenge token before issuing full access/refresh tokens).
  - Single-use hashed **recovery codes** generated at enrollment and regenerable after re-authentication.
- Session & device history (IP, User-Agent, last active timestamp), single-session revocation, "Logout from all devices", login attempt history, IP/account rate limiting, and progressive account lockout.

### 3.3 Configurable Role-Based Access Control (`roles`, `permissions`)
- Granular permission registry (`module:resource:action`, e.g., `contracts:contract:read`, `contracts:contract:transition`, `documents:document:download`, `integrations:credential:manage`).
- Built-in system starter roles (`Owner`, `Admin`, `Legal Reviewer`, `Contract Manager`, `Contributor`, `Viewer`) seeded per organization, plus **unlimited custom roles**.
- Scoped permission grants:
  - **Organization-wide role assignments**
  - **Department-level role assignments**
  - **Contract-specific ACL overrides** (grant/deny specific users or teams on sensitive contracts)
  - **Document-specific ACL overrides** (restrict confidential annexes or signed originals)
- Centralized authorization evaluator enforcing deny-wins / explicit precedence, audited on every sensitive action.

### 3.4 Counterparty CRM (`counterparties`)
- **Counterparty Organizations**: Legal name, trade name, registration number, GSTIN, PAN (optional/jurisdiction-specific), registered address, billing address, country, industry, website, organization type (Vendor, Customer, Partner, Landlord, etc.), notes, parent/subsidiary organization hierarchy, and supporting KYC/compliance documents.
- **Counterparty Contacts (POCs)**: Unlimited contacts per counterparty with full name, email, phone, designation, department, contact type, primary contact indicator, authorized signatory indicator, active/inactive status, and notes.
- **Many-to-Many Contract Associations**: Multiple counterparties per contract (e.g., tri-party agreements), multiple contacts per counterparty, contacts linked across multiple contracts.
- **CRM Intelligence**: Duplicate detection (fuzzy legal name + exact tax ID/registration/domain matching), counterparty relationship history, and advanced search/filtering.

### 3.5 Contract Management (`contracts`)
- Contract creation from blank form, uploaded document, existing template, or duplicated contract.
- Built-in + custom contract categories (initial seed: NDA, MSA, SLA, Employment, Vendor, Customer, Purchase, Partnership, Lease, Custom).
- Configurable auto-numbering, contract owners, department assignments, counterparty/contact links, contract value & multi-currency metadata, effective/expiry/renewal dates, custom JSONB metadata fields, and tags.
- Parent-child contract relationships (e.g., MSA -> SOW, Original -> Amendment, Master -> Addendum).
- Full lifecycle actions: Renewal, Amendment, Duplication, Termination, Archival, and Restore.
- Full-text search, faceted filtering, saved views, and exports.

### 3.6 Fully Flexible Contract Lifecycle (`contracts` lifecycle engine)
- **No hardcoded linear state machine.**
- Organizations define custom **Contract Statuses** (with semantic category tags like `draft`, `in_review`, `negotiation`, `approval`, `signing`, `active`, `expired`, `terminated`, `archived`) and optional **Allowed Transitions** (permissive mode by default: any status can move forward or backward; optional strict mode per status/category).
- Users with permission can move forward, move backward, return to draft, send back for revision, reopen completed/archived contracts, reassign reviewers, change participants, and restart review.
- **Separation of Concerns**:
  - `contract.status_id` represents the **business workflow status**.
  - `approval_requests` / `approval_decisions` record formal sign-offs.
  - `signature_requests` / `signature_events` record legally significant e-signature events.
  - `contract_status_history` and `audit_logs` record every transition with actor, reason, timestamp, and metadata.

### 3.7 Document Management Engine (`documents`)
- Built as an independent, reusable module attachable to contracts, counterparties, templates, or obligation evidence.
- Supported formats: PDF, DOCX, DOC, TXT, PNG/JPG/TIFF/WebP images, scanned PDFs, XLSX, CSV.
- Features:
  - Direct-to-object-storage presigned uploads, bulk uploads, and multipart/resumable uploads for large files.
  - In-browser PDF preview (`PDF.js`) and DOCX preview/rendering.
  - Immutable **Document Versioning** (upload new version, compare versions side-by-side/redline text diff, restore previous version as new head version).
  - Document replacement, comments, spatial/text annotations, and redline tracking.
  - **OCR pipeline** (Tesseract for scanned PDFs/images) and full-text extraction/indexing (`tsvector`).
  - Document classification, SHA-256 file integrity checksums, secure time-limited presigned downloads, document-level permissions, and full audit history.
  - Zero reliance on ephemeral local disk for persisted documents.

### 3.8 Contract Templates & Clause Library (`templates`, `clauses`)
- Authoring templates via TipTap rich-text editor or uploading `.docx` templates (`docxtpl` Jinja2-style placeholders).
- Dynamic placeholder registry (mapped to contract/counterparty/custom fields + user prompts).
- Reusable, versioned **Clause Library** with standard, fallback, and aggressive variants, categorization, and search.
- Template categories, versioning, permissions, live preview, DOCX & PDF generation, and AI-assisted clause/template drafting.

### 3.9 Configurable Workflow Engine (`workflows`, `approvals`)
- Visual node-based workflow builder (drag-and-drop canvas) supporting:
  - **Trigger nodes** (manual launch, contract created, status changed, value threshold met)
  - **Approval nodes** (sequential, parallel all-must-approve, parallel any-one-approves, role/department/user dynamic assignees)
  - **Condition nodes** (contract value, category, department, jurisdiction, custom field rules)
  - **Notification nodes** (in-app, email, webhook)
  - **Integration nodes** (e.g., trigger signature request, external webhook)
  - **Action nodes** (update status, assign owner, create obligation)
- Features: reassignment, delegation, SLA due dates, automated escalations, rejection, revision requests ("send back to step X or draft"), and immutable **Workflow Versioning** (in-flight instances stay pinned to the version they started on).
- Automation remains **strictly optional**—organizations can run contracts completely manually without configuring workflows.

### 3.10 Collaboration (`collaboration`)
- Internal comments, `@mentions`, threaded discussions, and comment resolution.
- Document annotations and revision requests.
- Action items linked to contracts or comments with assignees and due dates.
- Controlled external collaboration links (scoped, expiring, optional OTP/email verification) for counterparty review and negotiation history.
- Unified activity timeline combining comments, status changes, document versions, approvals, and signature events.

### 3.11 Digital Signature Integrations (`signatures`)
- Provider-independent adapter architecture supporting DocuSign, eMudhra, Leegality, Digio, and future providers via organization-owned credentials.
- Connection testing, sandbox vs production mode toggle, signature request creation, multi-signatory sequential/parallel routing, reminder triggers, inbound webhook verification & processing, real-time signing status, automatic retrieval & archival of completed signed PDF + audit certificate as a new document version.
- Strict compliance rule: **Never expose secret keys to the frontend**, and **never misrepresent sandbox/test signatures as legally binding**.

### 3.12 Renewals & Obligations (`renewals`, `obligations`)
- Expiry and renewal date tracking, notice period calculation, auto-renewal flags, renewal history, and configurable multi-stage reminders (e.g., 90/60/30/7 days prior).
- Manual + AI-assisted obligation extraction from contracts.
- Obligation assignment, recurring or one-off deadlines, completion workflow with **evidence document attachments**, overdue alerts, and escalation rules.

### 3.13 Notification Engine (`notifications`)
- Multi-channel delivery: In-app notification center + Transactional email (Resend / Brevo / SMTP).
- Coverage: Verification, password reset, invitations, assignments, review requests, approvals/rejections/revisions, signature events, expiry/renewal reminders, overdue obligations, and integration failure alerts.
- Features: Organization-branded HTML/text email templates, per-user notification preferences, scheduled reminders, **Transactional Outbox Pattern**, exponential backoff retries, delivery logs, and dead-letter/failed tracking.

### 3.14 AI Contract Intelligence (`ai`)
- **Provider Abstraction**: Default Groq LLM inference (free tier compatible, zero hardcoded model names across app code) + OpenAI-compatible LLM adapters + pluggable Embedding adapters + hybrid lexical/vector RAG.
- **Extraction**: Title, contract number, parties, counterparties, effective/expiry/renewal dates, value, currency, governing law, renewal terms, key clauses—persisted as structured suggestions requiring **human verification** before overwriting authoritative contract fields.
- **Analysis**: Summarization, clause extraction & classification, risk scoring, missing clause detection, obligation extraction, cross-version/cross-contract comparison, inconsistent term detection.
- **AI Assistant**: Contract-scoped Q&A and repository-wide RAG Q&A with **source & page citations**.
- **AI Drafting**: Generate full contract drafts, generate/rewrite clauses, suggest fallback alternatives, draft amendments.
- **AI Playbooks**: Organization-defined review rules (liability caps, confidentiality, payment terms, termination, governing law) evaluated against contract text with pass/warning/fail findings and suggested redlines.
- **Governance**: Prompt versioning, token/usage tracking per org, rate-limit queuing/graceful degradation, and human-in-the-loop verification.

### 3.15 Analytics, Search & Reporting (`analytics`, `reports`)
- **Personalized Dashboard**: Contract counts by status/category, pending approvals, pending signatures, expiring soon, upcoming renewals, overdue obligations, recent activity feed, department/counterparty analytics, contract value distribution, monthly trends, and approval turnaround metrics.
- **Global Search & Command Palette (`Ctrl + K` / `Cmd + K`)**: Instant search across contracts, documents (full-text), counterparties, contacts, templates, and quick navigation actions.
- **Reporting & Exports**: Saved filter views, CSV export, XLSX export, PDF summary reports, and custom report builder.

### 3.16 Integration Management (`integrations`)
- Unified integration hub for AI providers, Signature providers, Storage providers, Email providers, OAuth providers, and Outbound Webhooks.
- Encrypted credential storage (AES-256-GCM / envelope encryption), connection health testing, credential rotation, revocation, status indicators, and detailed integration call logs.

---

## 4. Non-Functional Requirements

| Category | Requirement |
| :--- | :--- |
| **Security & Privacy** | Argon2id passwords, JWT + rotating refresh tokens, TOTP MFA, strict RBAC, PostgreSQL composite FKs + RLS, encrypted integration secrets, signed webhook verification, zero secrets in logs/frontend. |
| **Scalability & Performance** | API p95 < 300ms for standard reads; direct presigned object storage uploads/downloads so large files never proxy through small API containers; async processing for OCR, AI, and exports. |
| **Reliability & Graceful Degradation** | Transactional outbox for notifications/webhooks; idempotent background jobs; clear UI/API degradation states when free-tier AI/email/storage quotas are reached. |
| **Usability & Accessibility** | WCAG 2.1 AA keyboard navigation, light & dark modes, responsive layouts, zero cluttered admin templates. |
| **Portability & Zero-Cost Viability** | Full local stack via Docker Compose (`postgres+pgvector`, `redis`, `minio`, `api`, `worker`, `frontend`); free-tier hosted deployment viable on Cloudflare Workers/Pages (Next.js) + Render + Neon + R2 + Upstash + Resend/Brevo + Groq. |
