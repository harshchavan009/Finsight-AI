# FinSight AI Security Audit Report

**Audit Date:** December 10, 2026
**Scope:** Backend (`FastAPI`, `SQLAlchemy`, `LangGraph`, `pgvector`, `Redis`), Frontend (`Next.js 16.5.1`, `React 19.2.1`), Infrastructure (`Docker Compose`, `Render`, `Vercel`, `GitHub Actions`).

## 1. Secrets, Credentials & Environment Handling
- **Backend-Only API Keys:** `FMP_API_KEY`, `ALPHA_VANTAGE_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, and `JWT_SECRET_KEY` are loaded strictly on the backend via Pydantic `Settings` (`backend/app/core/config.py`) and masked by `Settings.mask_secret()` before any diagnostic output.
- **Public Env Surface:** Only `NEXT_PUBLIC_API_URL` is exposed to the browser bundle.
- **Production Guards:** `Settings.validate_production_security()` rejects startup when `ENVIRONMENT=production` with `DEBUG=true` or with a default/weak `JWT_SECRET_KEY` (< 32 chars).
- **File Exposure Checks:**
  - `.gitignore` excludes `.env`, `.env.*`, `.venv`, `__pycache__`, `.next`, `node_modules`.
  - `backend/.dockerignore` and `frontend/.dockerignore` exclude `.env`, `.env.*`, and `.git` from container image layers.
  - `productionBrowserSourceMaps: false` and `poweredByHeader: false` configured in `frontend/next.config.mjs`.
  - OpenAPI `/docs` and `/redoc` disabled when `ENVIRONMENT=production`.

## 2. Authentication, Password Hashing & Access Control
- **Password Hashing:** `argon2-cffi` (`Argon2id`) implemented in `backend/app/core/security.py` and persisted in `users` table (`0006_users_auth`).
- **Session Tokens:** HS256 JWT stored in `HttpOnly`, `SameSite=Lax` cookie (`Secure=true` in production) and Bearer header support.
- **Protected Admin Routes:** `/api/v1/admin/overview`, `/api/v1/admin/providers/probe`, and `POST /api/v1/providers/probe` enforce `Depends(require_admin)` returning `401` for unauthenticated callers and `403` for non-admin roles.

## 3. Rate Limiting, CORS & HTTP Security Headers
- **API & LLM Rate Limiting:** `ApiRateLimitMiddleware` (`backend/app/core/security_middleware.py`) backed by Redis enforces:
  - Standard API routes: `120 requests/min` per IP (`API_RATE_LIMIT_PER_MIN`).
  - Sensitive / LLM / Auth routes (`/rag/ask`, `/rag/ingest`, `/agents/run`, `/reports`, `/auth/login`, `/auth/register`): `15 requests/min` per IP (`LLM_RATE_LIMIT_PER_MIN`), returning HTTP `429` with `Retry-After: 60`.
- **CORS Policy:** Restricted to explicit `CORS_ORIGINS` allowlist, explicit methods (`GET`, `POST`, `PUT`, `DELETE`, `OPTIONS`), and explicit headers (`Authorization`, `Content-Type`).
- **Security Headers:**
  - Backend (`SecurityHeadersMiddleware`): `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-XSS-Protection: 0`, `Cache-Control: no-store` on `/auth` and `/admin`, and `Strict-Transport-Security` in production.
  - Frontend (`frontend/next.config.mjs`): Strict `Content-Security-Policy` (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `connect-src 'self' <API_URL>`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`.

## 4. Input Sanitization & Prompt-Injection Defenses
- **Ticker & Form Sanitization:** `sanitize_ticker()` enforces `^[A-Z0-9.\-]{1,12}$`; `sanitize_plain_text()` strips control bytes and escapes HTML brackets on user inputs (questions, transcript uploads, titles).
- **Prompt-Injection Defense (`backend/app/rag/llm_factory.py`):** Untrusted SEC filing text, 8-K releases, uploaded transcripts, and reviewer notes pass through `sanitize_untrusted_text()`, redacting instruction-override patterns (`ignore previous instructions`, `reveal system prompt`, `<|im_start|>`, role prefixes `SYSTEM:`/`ASSISTANT:`/`DEVELOPER:`). Retrieved chunks are isolated inside `<evidence>` tags with strict system instructions.

## 5. Dependency & Repository Audits
- **Backend Dependency Audit (`pip-audit`):** `No known vulnerabilities found` (after installing `argon2-cffi`, `PyJWT`, `pip-audit`).
- **Frontend Dependency Audit (`npm audit --audit-level=high`):** `found 0 vulnerabilities` after upgrading `next` to `16.5.1`, `react`/`react-dom` to `19.2.1`, `eslint` to `9.39.5`, and `eslint-config-next` to `16.5.1`.
- **Database Least-Privilege Recommendation:** Local development uses dedicated `finsight` role scoped to `finsight` database; production deployments (`render.yaml`) provision isolated managed Postgres credentials and should avoid superuser roles for the application runtime user.
- **Automated Security & Full Test Suite:** `pytest -v` (`34 passed`, including `tests/test_security.py`), `ruff check .` (`All checks passed`), `eslint src` (`0 errors`), `tsc --noEmit` (`0 errors`), `next build` (`passed`).
