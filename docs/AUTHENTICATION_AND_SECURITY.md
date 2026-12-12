# Authentication, Authorization & Security Architecture

**Document Status:** Phase 0 Baseline  
**Compliance Focus:** OWASP ASVS Level 2 alignment, zero-trust tenant authorization, cryptographic secret hygiene.

---

## 1. Password Security & Account Lifecycle

- **Hashing Algorithm:** **Argon2id** via `argon2-cffi` (`time_cost=3`, `memory_cost=65536` [64 MiB], `parallelism=4`, 16-byte random salt). Note: On 512 MB Render free-tier containers, concurrency for login/signup endpoints is rate-limited/semaphored (e.g., max 4 concurrent Argon2 hashes) to prevent memory spikes.
- **Password Policy:** Minimum 10 characters, max 128 characters, checked against common breached-password patterns / non-empty entropy check; no arbitrary special-char rules that weaken passphrases.
- **Email Verification:** Newly registered users receive a single-use 256-bit random token (stored as SHA-256 hash in `email_verification_tokens`, 24-hour TTL). Unverified users cannot access tenant workspaces or accept invitations.
- **Password Reset:** Always returns generic `202 Accepted` regardless of email existence to prevent account enumeration; single-use SHA-256 hashed token (30-minute TTL); resetting password **revokes all active sessions & refresh token families**.

---

## 2. Token Architecture & Session Management

### 2.1 JWT Access Tokens + Rotating Refresh Tokens
- **Access Token:** Short-lived JWT (`15 minutes` TTL), signed with `HS256` (256+ bit `JWT_SECRET_KEY`) or `EdDSA`, containing minimal claims:
  - `sub` (`user_id`), `sid` (`session_id`), `jti`, `iat`, `exp`, `mfa` (boolean indicating MFA completed for session).
  - **No mutable permissions or org lists embedded in JWT**—RBAC is evaluated from fresh DB/short-TTL cache so role revocations take effect immediately.
- **Refresh Token:** Cryptographically random opaque 256-bit token, delivered via **`HttpOnly; Secure; SameSite=Lax`** cookie (with optional JSON body mode only if explicitly configured for mobile/API clients—browser Next.js client uses `HttpOnly` cookies + CSRF double-submit / Origin header verification!).
- **Refresh Token Rotation & Replay Detection:**
  - Every `POST /auth/refresh` atomically marks the presented `refresh_token.used_at = now()`, issues a new token in the same `family_id`, and links `replaced_by_id`.
  - If an already-used token is replayed (theft detection), the backend **immediately revokes the entire `family_id` AND revokes the parent `user_session`**, forcing re-authentication.
- **Session Control:** Users can list active sessions (`GET /auth/sessions`), revoke a specific device (`DELETE /auth/sessions/{session_id}`), or logout everywhere (`POST /auth/logout-all`).

---

## 3. Multi-Factor Authentication (MFA)

MFA is enforced as a cryptographic two-step authentication barrier, never a client-side UI flag:
1. **Enrollment:**
   - Authenticated user calls `POST /auth/mfa/totp/enroll` -> generates 160-bit random Base32 TOTP secret, encrypted with AES-256-GCM before saving to `user_mfa_methods (is_verified=false)`, returning `otpauth://` URI + QR SVG/payload.
   - User verifies a live 6-digit TOTP code (`POST /auth/mfa/totp/confirm`) -> sets `is_verified=true`, `users.mfa_enabled=true`, and generates **10 single-use recovery codes** (displayed once, stored hashed in `user_mfa_recovery_codes`).
2. **Login Flow when `mfa_enabled=true`:**
   - `POST /auth/login` verifies password, does **NOT** issue access/refresh tokens, and instead returns `200 OK {status: "mfa_required", mfa_challenge_token: "<short-lived signed 5-min JWT with scope='mfa_challenge'>"}`.
   - `POST /auth/mfa/verify` validates `mfa_challenge_token` + TOTP code (checking `last_totp_timestep` to prevent replay within ±1 window) OR a recovery code, then creates `user_session (mfa_verified_at=now())` and issues access + refresh tokens.
3. **Disable / Regenerate Recovery Codes:** Requires current password + valid TOTP code.

---

## 4. Google OAuth 2.0 / OIDC

- Uses Authorization Code Flow with **PKCE (`S256`)** and cryptographic `state` + `nonce` stored in Redis/signed cookie.
- Verifies Google ID Token signature against Google's JWKS and validates `iss`, `aud`, `exp`, and `email_verified == true`.
- If a verified Google email matches an existing account, links `oauth_accounts` safely only when `email_verified == true`; if user has MFA enabled, OAuth login STILL requires the MFA challenge step before session issuance.

---

## 5. Brute-Force Protection, Rate Limiting & Lockout

- **Redis Sliding-Window Rate Limiting** (with graceful in-memory fallback if Redis is temporarily unreachable):
  - Login: max 10 attempts / 15 min per IP, max 5 attempts / 15 min per email.
  - MFA verify: max 5 attempts / 5 min per `mfa_challenge_token`.
  - Password reset / verify resend: max 3 requests / 15 min per email.
- **Account Lockout:** After 10 consecutive failed password attempts on an account, `locked_until` is set progressively (15 min -> 1 hr -> admin/password-reset unlock), logged in `login_attempts` and `audit_logs`.

---

## 6. Centralized RBAC Evaluation Engine

Permission evaluation follows a deterministic algorithm in `PermissionEvaluator.has_permission(ctx, permission_code, resource=None)`:
1. Verify `membership.status == 'active'`.
2. If `membership.is_owner == true`: grant **unless** explicitly overridden by a resource-level `deny`? *(Design choice: Organization Owner retains full org access to prevent permanent admin lockout, while non-owners follow strict ACL precedence)*.
3. Check `resource_permissions` (if `resource` provided, e.g., `contract` or `document`):
   - Any matching active `effect = 'deny'` (for user, user's department, or user's role) -> **DENY immediately**.
   - Any matching active `effect = 'allow'` -> **ALLOW**.
4. Aggregate permissions from `user_role_assignments`:
   - Org-wide roles (`department_id IS NULL`) apply everywhere.
   - Department-scoped roles (`department_id = resource.department_id`) apply when the resource belongs to that department (or when listing resources within that department).
5. Default: **DENY**.

---

## 7. Encryption, Webhooks & Transport Security

- **Credential Vault (`integration_credentials`):** AES-256-GCM authenticated encryption using `INTEGRATION_ENCRYPTION_KEY` (32-byte key). Each credential uses a unique 96-bit nonce and Associated Authenticated Data (`AAD = f"{organization_id}:{credential_id}"`) preventing ciphertext swapping across tenants!
- **Outbound Webhooks:** Signed with `X-CLM-Signature: t=<unix_ts>,v1=<hmac_sha256>` over `f"{timestamp}.{raw_body}"` using each endpoint's encrypted signing secret.
- **Inbound Webhooks (DocuSign/Leegality/Resend):** Verified via provider HMAC/RSA signatures + timestamp tolerance + `inbound_webhook_events(provider_code, external_event_id)` idempotency.
- **HTTP Security Headers:** `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, strict CORS allowlist (`FRONTEND_URL`), and strict CSP on the frontend.
- **Log Redaction:** Structured logger scrubs `authorization`, `cookie`, `password`, `token`, `secret`, `api_key`, and `totp` fields automatically.
