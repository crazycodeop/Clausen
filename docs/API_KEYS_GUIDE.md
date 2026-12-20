# Clausen API Keys and Credentials Guide

This guide explains **exactly how to obtain each optional credential** step by step, where to put it in your local `.env` file, and how to confirm it works.

> **Security rule:** Never paste real API keys, client secrets, or passwords into chat, screenshots, or Git commits. Enter them only in your local `.env` file (which is gitignored).

---

## 1. Credentials You Do NOT Need Locally

Skip creating accounts for these during local development — Clausen already handles them locally at $0 cost:

| Feature | Why No External Account Is Needed |
| --- | --- |
| **PostgreSQL database** | Runs locally in Docker (`postgres` container). |
| **Document / template storage** | Runs locally in Docker (`minio` / RustFS container). |
| **Email testing & verification links** | Captured locally by Mailpit (`http://localhost:8025`). |
| **E-signature workflows** | Built-in Sandbox signature simulator works out of the box. |
| **Redis / background jobs** | Local Redis container runs automatically (or set `REDIS_ENABLED=false` to use PostgreSQL jobs only). |
| **AI basic testing** | Local deterministic heuristic fallback runs automatically when `GROQ_API_KEY` is blank. |
| **WebDAV HTTPS tunnel** | Cloudflare Quick Tunnels (`cloudflared`) need **no account and no API key**. |

Every external account below is **optional**.

---

## 2. Groq API Key (Recommended Free Real AI)

1. **What it does in Clausen:** Powers real LLM extraction of contract terms, clause risk review, and AI chat (`openai/gpt-oss-20b` for chat, `openai/gpt-oss-120b` for extraction).
2. **Mandatory or optional?** Optional (local fallback runs without it).
3. **Permanent free tier?** Yes ($0, no credit card required, rate-limited per org).
4. **Official URL:** https://console.groq.com
5. **Create an account:** Open the link above, click **Sign in** / **Get Started**, and register using Google, GitHub, or email.
6. **Open the dashboard:** After signing in, look at the left navigation sidebar and click **API Keys** (direct URL: `https://console.groq.com/keys`).
7. **Select button:** Click **Create API Key**.
8. **Generate the key:** Enter a clear label such as `clausen-local-dev`, click **Submit**, and copy the generated key immediately (it starts with `gsk_` and is shown only once).
9. **Permissions:** Standard default key permissions work for chat completions.
10. **Environment variable name:** `GROQ_API_KEY`
11. **Add to local `.env`:**
    ```env
    AI_DEFAULT_LLM_PROVIDER=groq
    AI_DEFAULT_CHAT_MODEL=openai/gpt-oss-20b
    AI_DEFAULT_EXTRACTION_MODEL=openai/gpt-oss-120b
    GROQ_API_KEY=gsk_your_copied_key_here
    ```
12. **Restart and verify:**
    ```bash
    docker compose restart api worker
    ```
    Open a contract in Clausen → **AI Review** → run an extraction or ask a question, and verify the response comes from Groq rather than the heuristic fallback (or check `docker compose logs api` for errors).

> **Alternative:** Each organization admin can also store a tenant-scoped Groq API key inside **Settings → Integrations** (encrypted with AES-256-GCM using `INTEGRATION_ENCRYPTION_KEY`).

---

## 3. Resend API Key (Optional Real Email Sending)

1. **What it does in Clausen:** Sends real verification, password reset, approval, and notification emails via Resend's HTTP API instead of Mailpit.
2. **Mandatory or optional?** Optional (Mailpit already catches all emails locally).
3. **Permanent free tier?** Yes (`3,000` emails/month, `100` emails/day, `3` domains, no credit card).
4. **Official URL:** https://resend.com
5. **Create an account:** Click **Get Started** and sign up with email or GitHub. Verify your email address.
6. **Open the dashboard:** In the left sidebar, click **API Keys** (`https://resend.com/api-keys`).
7. **Select button:** Click **Create API Key**.
8. **Generate the key:** Name it `clausen-local-dev`. For **Permission**, choose **Sending access**. If you have not verified a domain yet, keep **Domain** set to **All Domains** (in sandbox mode you can only send to your own Resend account email using `onboarding@resend.dev`). Copy the key starting with `re_`.
9. **Permissions:** `Sending access` is sufficient (do not grant full access unnecessarily).
10. **Environment variable names:** `EMAIL_PROVIDER`, `EMAIL_FROM_ADDRESS`, `RESEND_API_KEY`
11. **Add to local `.env`:**
    ```env
    EMAIL_PROVIDER=resend
    EMAIL_FROM_ADDRESS=onboarding@resend.dev
    EMAIL_FROM_NAME=Clausen
    RESEND_API_KEY=re_your_copied_key_here
    ```
12. **Restart and verify:**
    ```bash
    docker compose restart api worker
    ```
    Trigger a password reset or invite using your Resend account email address and confirm delivery in the Resend **Emails** log and your real inbox.

---

## 4. Brevo API Key (Alternative Optional Real Email — 300/day)

1. **What it does in Clausen:** Alternative free email provider (300 emails/day via Brevo REST API or SMTP).
2. **Mandatory or optional?** Optional. Only configure if you prefer Brevo over Resend.
3. **Permanent free tier?** Yes (`300` emails/day, no credit card).
4. **Official URL:** https://www.brevo.com
5. **Create an account:** Click **Sign up free**, verify your email and profile details.
6. **Open the dashboard:** Click your profile/company name in the top-right corner → **SMTP & API**.
7. **Select tab & button:** Open the **API Keys** tab → click **Generate a new API key**.
8. **Generate the key:** Name it `clausen-local-dev`, click **Generate**, and copy the key (`xkeysib-...`).
9. **Sender setup:** Go to **Senders, Domains & Dedicated IPs** → **Senders** and verify the sender email address you will put in `EMAIL_FROM_ADDRESS`.
10. **Environment variable names:** `EMAIL_PROVIDER`, `EMAIL_FROM_ADDRESS`, `BREVO_API_KEY`
11. **Add to local `.env`:**
    ```env
    EMAIL_PROVIDER=brevo
    EMAIL_FROM_ADDRESS=you@verified-domain.com
    EMAIL_FROM_NAME=Clausen
    BREVO_API_KEY=xkeysib_your_copied_key_here
    ```
12. **Restart and verify:** `docker compose restart api worker`, then trigger a test notification email and check Brevo **Transactional → Logs**.

---

## 5. Google OAuth Credentials (Optional "Sign in with Google")

1. **What it does in Clausen:** Enables Google OAuth login on the `/login` page.
2. **Mandatory or optional?** Optional (email/password + optional TOTP MFA work without it).
3. **Permanent free tier?** Yes ($0).
4. **Official URL:** https://console.cloud.google.com
5. **Create a project:** Click the project selector in the top bar → **New Project** → name it `Clausen Local` → click **Create**.
6. **Configure consent screen:** Left menu → **APIs & Services** → **OAuth consent screen** (or **Google Auth Platform → Overview**). Choose **External**, fill in App name (`Clausen`), user support email, and developer contact email. Under **Test users**, add your own Google email address. Keep publishing status as **Testing** for local dev.
7. **Create OAuth client:** Left menu → **Credentials** → **+ Create Credentials** → **OAuth client ID**.
8. **Configure client fields:**
   - Application type: **Web application**
   - Name: `Clausen Local Dev`
   - Authorized JavaScript origins: `http://localhost:3000`
   - Authorized redirect URIs: `http://localhost:3000/auth/google/callback`
9. **Copy credentials:** Click **Create** and copy **Client ID** and **Client Secret**.
10. **Environment variable names:** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`
11. **Add to local `.env`:**
    ```env
    GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
    GOOGLE_CLIENT_SECRET=GOCSPX-your_secret_here
    GOOGLE_REDIRECT_URI=http://localhost:3000/auth/google/callback
    ```
12. **Restart and verify:** `docker compose restart api frontend`, open `http://localhost:3000/login`, and test Google Sign In with the email you listed under **Test users**.

---

## 6. Cloudflare R2 Credentials (Optional Cloud Object Storage)

Only set this up if you want to test against real cloud S3-compatible storage instead of local RustFS.

1. **What it does in Clausen:** Stores uploaded DOCX templates, generated drafts, WebDAV versions, and contract attachments in Cloudflare R2 (`10 GB` free/month, zero egress).
2. **Mandatory or optional?** Optional (local RustFS handles this automatically in Docker).
3. **Permanent free tier?** Yes (`10 GB`/mo storage, `1M` Class A / `10M` Class B ops). Cloudflare typically asks for a payment method on file to enable R2 even if usage stays within the free allowance.
4. **Official URL:** https://dash.cloudflare.com
5. **Create an account:** Sign up and verify your email.
6. **Create a bucket:** In the left sidebar click **R2 Object Storage** → **Create bucket** → name it `clausen-dev-documents` → keep **Public access OFF** → click **Create bucket**.
7. **Create an API token:** On the R2 overview page click **Manage R2 API Tokens** (right sidebar) → **Create Account API token**.
8. **Set permissions:** Name it `clausen-local-dev`. Permission: **Object Read & Write**. Specify bucket: **Apply to specific buckets only** → select `clausen-dev-documents`. Click **Create Account API Token**.
9. **Copy values:** Save the **Access Key ID**, **Secret Access Key**, and your **Account ID** (from the R2 overview URL / S3 endpoint `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`).
10. **Environment variable names:** `STORAGE_BACKEND`, `S3_ENDPOINT_URL`, `S3_PUBLIC_ENDPOINT_URL`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET_NAME`, `S3_REGION`
11. **Add to local `.env`:**
    ```env
    STORAGE_BACKEND=s3
    S3_ENDPOINT_URL=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
    S3_PUBLIC_ENDPOINT_URL=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
    S3_ACCESS_KEY_ID=your_r2_access_key_id
    S3_SECRET_ACCESS_KEY=your_r2_secret_access_key
    S3_BUCKET_NAME=clausen-dev-documents
    S3_REGION=auto
    ```
    *(Note: `docker-compose.yml` overrides `S3_ENDPOINT_URL=http://minio:9000` for `api` and `worker`. Remove or change that override line in your local compose file only if switching containers to R2.)*
12. **Restart and verify:** Check `curl http://localhost:8000/api/v1/health/ready` confirms `"storage": {"ok": true}`, then upload a template DOCX and confirm it appears in your R2 bucket.

---

## 7. WebDAV & E-Signature Keys

- **WebDAV:** Requires **no external API key or account**. Clausen generates opaque scoped session tokens signed automatically on the backend (see [WEBDAV_LOCAL_SETUP.md](./WEBDAV_LOCAL_SETUP.md)).
- **E-Signature Sandbox:** Requires **no external API key**. Live outbound e-signature providers (`DocuSign`, `Leegality`, `Digio`, `eMudhra`) are not yet implemented in Clausen's codebase — do not pay for or configure those accounts yet.
