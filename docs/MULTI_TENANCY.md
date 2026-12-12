# Multi-Tenancy Architecture & Isolation Specification

**Document Status:** Phase 0 Baseline  
**Model:** Shared PostgreSQL Database, Shared Tables, Defense-in-Depth Isolation (App Context + Composite FKs + PostgreSQL RLS).

---

## 1. Core Security Guarantees

1. **Zero Client Trust:** Client-supplied `organization_id` fields in request bodies, query parameters, or unverified headers are NEVER trusted on their own.
2. **Derived Tenant Context:** Every authenticated request resolves `TenantContext(user_id, organization_id, membership_id, session_id)` strictly from:
   - Verified JWT access token (`sub` -> `user_id`, `sid` -> `session_id`), AND
   - Active workspace selection (`X-Organization-Id` header or `/orgs/{org_id}/...` path or session default) **verified against `organization_memberships` (`status = 'active'`)** on every request.
3. **Cross-Tenant Non-Existence Semantics:** Accessing a resource ID belonging to Organization B while authenticated in Organization A returns `404 Not Found` (never `403` with metadata leakage, and never `200`).

---

## 2. Four Layers of Tenant Isolation

### Layer 1: Request Dependency (`TenantContext`)
- FastAPI dependency `get_tenant_context()` resolves `current_user`, verifies `session_id` is not revoked, validates `organization_id` membership (`active`), and binds `TenantContext` onto the request.
- Unscoped endpoints (like `/auth/login`, `/auth/me/workspaces`) explicitly use `get_current_user()` instead of `get_tenant_context()`.

### Layer 2: Tenant-Scoped Repository Base Class
- All tenant repositories inherit from `TenantRepository[ModelT]` whose base query builders (`_base_query()`) automatically append `.where(Model.organization_id == self.ctx.organization_id)`.
- Creates automatically inject `organization_id = self.ctx.organization_id` instead of reading it from Pydantic input schemas.

### Layer 3: Database Composite Foreign Keys
- Every tenant-owned parent table defines `UNIQUE (organization_id, id)`.
- Every child relation uses composite foreign keys:
  ```sql
  FOREIGN KEY (organization_id, contract_id)
      REFERENCES contracts (organization_id, id) ON DELETE CASCADE
  ```
- Even if an application bug attempts to attach a counterparty or document from Org B to a contract in Org A, PostgreSQL raises an immediate `IntegrityError` and rolls back the transaction.

### Layer 4: PostgreSQL Row-Level Security (RLS) with PgBouncer Safety
- All tenant-owned tables enable and force RLS:
  ```sql
  ALTER TABLE contracts ENABLE ROW LEVEL SECURITY;
  ALTER TABLE contracts FORCE ROW LEVEL SECURITY;

  CREATE POLICY tenant_isolation_contracts ON contracts
      USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
      WITH CHECK (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
  ```
- **Crucial Neon / PgBouncer Transaction Pooling Rule:**
  - Session-level `SET app.current_organization_id = ...` breaks under PgBouncer transaction pooling!
  - Therefore, our SQLAlchemy session dependency opens a transaction and executes:
    ```sql
    SELECT set_config('app.current_organization_id', :org_id, true);
    ```
    where `is_local = true` (`SET LOCAL`), guaranteeing the variable is scoped strictly to the current transaction and automatically cleared when the connection returns to the pool.
- **Migration & Superuser Rule:** Application runtime connects using a dedicated non-superuser DB role (`clm_app_user`) that does NOT have `BYPASSRLS`, ensuring RLS policies are always enforced in runtime queries (while Alembic migrations run under owner/admin credentials).

---

## 3. Background Job & Worker Tenant Propagation

Background tasks (Celery or DB `background_jobs` drainer) have no HTTP request context. To preserve isolation:
1. Every `background_jobs` and `outbox_events` record explicitly stores `organization_id`.
2. Before invoking any domain service inside a worker task, the task runner establishes a scoped transaction with `set_config('app.current_organization_id', str(job.organization_id), true)` and constructs a synthetic `SystemTenantContext(organization_id=job.organization_id, actor_type='worker')`.
3. Cross-tenant scheduled sweeps (like daily renewal checks) first query active organizations via a controlled system helper, then spawn **per-organization** jobs/transactions so one tenant's data is never mixed in memory with another tenant's data.

---

## 4. Object Storage Tenant Partitioning

Documents stored in MinIO / Cloudflare R2 follow strict key namespacing:
```text
orgs/{organization_id}/documents/{document_id}/v{version_number}/{uuid}_{sanitized_filename}
orgs/{organization_id}/exports/{export_id}/{filename}
```
- Presigned URLs are generated exclusively for the exact `storage_key` whose `organization_id` prefix matches `TenantContext.organization_id`.
- Users never supply raw S3 keys.

---

## 5. Mandatory Isolation Test Suite

Every phase introducing a new tenant-owned module MUST include automated tests in `tests/isolation/` verifying:
1. Org A user cannot `GET`, `PATCH`, `DELETE`, or transition Org B resources by ID (`404`).
2. Org A user cannot link Org B `counterparty_id`, `document_id`, `template_id`, `role_id`, or `workflow_id` inside an Org A request (rejected at service + composite FK layer).
3. Direct SQL query under `clm_app_user` with `app.current_organization_id` set to Org A returns zero rows from Org B.
4. AI RAG search (`document_chunks` / `document_embeddings`) and global `Ctrl+K` search never return Org B snippets or citations to Org A.
