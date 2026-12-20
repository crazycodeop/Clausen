# Clausen Local Development Setup

Run Clausen locally at **$0 cost** using Docker Compose. PostgreSQL, S3-compatible document storage (RustFS), email capture (Mailpit), Redis, Celery background worker, FastAPI backend, and Next.js frontend all run on your machine with persistent Docker volumes.

No paid subscriptions or external API keys are required to start developing and testing.

## 1. Prerequisites

Install on your machine:

- **Docker Desktop** (macOS / Windows) or **Docker Engine + Compose v2** (Linux)
- **Git**

Optional (only if testing Microsoft Word desktop editing via HTTPS):

- **cloudflared** (Cloudflare Quick Tunnel CLI — free, no account required). See [WEBDAV_LOCAL_SETUP.md](./WEBDAV_LOCAL_SETUP.md).

## 2. Services Started by Docker Compose

| Service | Container Image | Host URL / Port | Purpose |
| --- | --- | --- | --- |
| `frontend` | Next.js dev server (`./frontend`) | `http://localhost:3000` | Clausen web application |
| `api` | FastAPI + Uvicorn (`./backend`) | `http://localhost:8000` | REST API, WebDAV endpoint, Swagger docs (`/docs`) |
| `worker` | Celery worker (`./backend`) | Internal | Async background task runner |
| `postgres` | `pgvector/pgvector:pg16` | `localhost:5433` | Primary database (persistent volume `postgres_data`) |
| `minio` | `rustfs/rustfs:latest` | `http://localhost:9000` (API) / `http://localhost:9001` (console) | S3-compatible object storage (persistent volume `minio_data`) |
| `minio-init` | One-shot init container | Internal | Ensures bucket `clm-documents` exists |
| `mailpit` | `axllent/mailpit:latest` | `localhost:1025` (SMTP) / `http://localhost:8025` (web inbox) | Captures all outgoing emails locally |
| `redis` | `redis:7-alpine` | `localhost:6379` | Optional local cache & Celery broker (`redis_data`) |

Default local credentials (from `.env.example`):

- **PostgreSQL:** `clm_admin` / `clm_dev_password` / database `clm_db`
- **RustFS (S3) Console:** `minioadmin` / `minioadmin` (`http://localhost:9001`)
- **Mailpit Web Inbox:** No login (`http://localhost:8025`)

> Note: Clausen runs its database migrations automatically when the `api` container starts (`alembic upgrade head`).

## 3. First-Time Setup

```bash
# 1. Copy the environment variable template
cp .env.example .env

# 2. (Optional) Generate strong local secrets for JWT & integration vault
python3 -c "import secrets; print('JWT_SECRET_KEY=' + secrets.token_urlsafe(48))"
python3 -c "import secrets; print('INTEGRATION_ENCRYPTION_KEY=' + secrets.token_urlsafe(32))"
# Update those two lines inside your local .env file (never commit .env).

# 3. Start all services and build images
docker compose up -d --build
```

Check container status:

```bash
docker compose ps
```

Verify the backend is ready:

```bash
curl http://localhost:8000/api/v1/health/ready
```

Open Clausen in your browser at `http://localhost:3000`, register your first account, and check `http://localhost:8025` (Mailpit) to click the email verification link.

## 4. Load the 5 Sample Contract Templates

After creating your organization, either:

- Open **Contract Templates** in the UI (`http://localhost:3000/templates`) and click **Load Sample Templates**, **or**
- Run the CLI seeder inside the API container:

```bash
docker compose exec api python -m app.modules.templates.seed --email you@example.com
```

See [SAMPLE_TEMPLATES.md](./SAMPLE_TEMPLATES.md) for the full list of templates, placeholders, and testing walkthrough.

## 5. Local AI Mode (Zero Cost)

When `GROQ_API_KEY` is left empty in `.env`, Clausen automatically uses a deterministic local heuristic fallback for contract extraction and AI review so you can test the UI without any external AI account.

To connect a free real LLM, follow the Groq instructions in [API_KEYS_GUIDE.md](./API_KEYS_GUIDE.md) and add `GROQ_API_KEY` to `.env`, then restart the API container:

```bash
docker compose restart api worker
```

## 6. Common Commands

```bash
# View live logs for API and frontend
docker compose logs -f api frontend

# Stop all containers (keeps database & uploaded documents)
docker compose down

# Start again without rebuilding
docker compose up -d

# Rebuild after dependency changes (requirements.txt / package.json)
docker compose up -d --build api frontend worker

# Run database migrations manually
docker compose exec api alembic upgrade head

# Run backend lint and tests
docker compose exec api sh -c "ruff check app tests scripts && pytest -q"

# Run frontend unit tests, lint, and production build
docker compose exec frontend sh -c "npm test && npm run lint && npm run build"

# FULL RESET: stop containers AND wipe all local DB/storage/cache volumes
docker compose down -v
docker compose up -d --build
```

> **Warning:** `docker compose down -v` permanently deletes all local PostgreSQL data, uploaded DOCX templates, and contract documents.

## 7. Local Configuration Notes

- **`.env` branding defaults:** If your existing `.env` was created before the Clausen rename, check `APP_NAME=Clausen`, `EMAIL_FROM_ADDRESS=noreply@clausen.app`, and `EMAIL_FROM_NAME=Clausen`.
- **`PUBLIC_API_URL`:** Defaults to `http://localhost:8000` (and is not overridden by `docker-compose.yml`). Set `PUBLIC_API_URL` in `.env` when using a temporary HTTPS tunnel for desktop WebDAV editing.
- **PDF Viewer Worker:** `PdfViewerClient.jsx` currently loads `pdf.worker.min.mjs` from `https://unpkg.com`, so rendering in-browser PDF previews requires internet access.
