# FinSight AI Security Audit Report

**Audit Date:** December 11, 2026
**Scope:** Backend (`FastAPI`, `SQLAlchemy`, `LangGraph`, `pgvector`, `Redis`, SEC EDGAR / FMP / FRED / Alpha Vantage adapters, Alerts & OAuth2), Frontend (`Next.js 16.5.1`, `React 19.2.1`, `Three.js` / R3F hero, `Recharts`, `Lightweight Charts`), Infrastructure (`Docker Compose`, `Render`, `Vercel`, `GitHub Actions`).

## 1. Secrets, Credentials & Environment Handling
- **Backend-Only API Keys:** `FMP_API_KEY`, `ALPHA_VANTAGE_API_KEY`, `FRED_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GOOGLE_CLIENT_SECRET`, `SMTP_PASSWORD`, and `JWT_SECRET_KEY` are loaded strictly on the backend via Pydantic `Settings` (`backend/app/core/config.py`) and masked by `Settings.mask_secret()` before diagnostic display on `/providers` and `/status`.
- **Public Env Surface:** Only `NEXT_PUBLIC_API_URL` and optional canonical `NEXT_PUBLIC_SITE_URL` are exposed to the Next.js bundle.
- **Production Guards:** `Settings.validate_production_security()` rejects startup when `ENVIRONMENT=production` with `DEBUG=true` or with a default/weak `JWT_SECRET_KEY` (< 32 chars).
- **Exposed Files & Git History Check:**
  - Verified zero `.env`, `.pem`, `.key`, or `.map` secrets committed in `git ls-files` or `git log -p` history (`GIT_HISTORY_NO_SECRETS`).
  - Live HTTP probes against `http://localhost:3000/.env`, `http://localhost:3000/.git/HEAD`, `http://localhost:8000/.env`, and `http://localhost:8000/.git/HEAD` returned `HTTP/1.1 404 Not Found`.
  - `productionBrowserSourceMaps: false` and `poweredByHeader: false` configured in [next.config.mjs](file:///Users/harsh/Desktop/Finsight-AI/frontend/next.config.mjs); OpenAPI `/docs` and `/redoc` disabled when `ENVIRONMENT=production`.

## 2. Authentication, Password Hashing, OAuth2 & Access Control
- **Password Hashing:** `argon2-cffi` (`Argon2id`) implemented in [security.py](file:///Users/harsh/Desktop/Finsight-AI/backend/app/core/security.py), tested with registration, login, password change, and password reset token hashing (SHA-256 hashed tokens stored in DB with expiry).
- **Session Tokens:** HS256 JWT stored in `HttpOnly`, `SameSite=Lax` cookies (`Secure=true` in production) with active-account check on every authenticated lookup.
- **Google OAuth2 Hygiene:** `GET /api/v1/auth/oauth/google/url` & `/callback` in [auth.py](file:///Users/harsh/Desktop/Finsight-AI/backend/app/api/routes/auth.py) sign `state` with short-lived HS256 JWT (`typ="google_oauth_state"`), require verified email claims, and redirect only to fixed `${FRONTEND_URL}/watchlists` (zero user-controlled open redirects).
- **Protected Admin RBAC:** All `/api/v1/admin/*` endpoints (`/overview`, `/telemetry`, `/users`, `/users/{id}`, `/providers/probe`) and `POST /api/v1/providers/probe` enforce `Depends(require_admin)`, returning `401` unauthenticated and `403` for non-admin roles, and block self-demotion or self-deactivation.
- **Private Report Share Tokens:** [reports/service.py](file:///Users/harsh/Desktop/Finsight-AI/backend/app/reports/service.py) mints 192-bit cryptographic tokens (`secrets.token_urlsafe(24)`), stores only SHA-256 hashes in `report_share_tokens`, and enforces immediate `404` on revocation or expiry.

## 3. Rate Limiting, CORS & HTTP Security Headers
- **API, LLM, Auth, Alert & Share Rate Limiting:** `ApiRateLimitMiddleware` ([security_middleware.py](file:///Users/harsh/Desktop/Finsight-AI/backend/app/core/security_middleware.py)) enforces Redis-backed sliding-window limits:
  - Standard API routes: `API_RATE_LIMIT_PER_MIN` (`300/min` default dev).
  - Sensitive / LLM / Auth / Email / Share routes (`/rag/ask`, `/rag/ingest`, `/agents/run`, `/reports`, `/share`, `/evaluate`, `/auth/login`, `/auth/register`, `/auth/password-reset/*`, `/auth/password-change`, `/auth/verify-email/*`, `/auth/oauth/google/*`): `15 requests/min` per IP (`LLM_RATE_LIMIT_PER_MIN`), returning HTTP `429` with `Retry-After: 60`.
- **CORS Policy:** Restricted to explicit `CORS_ORIGINS`, methods (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`), and headers (`Authorization`, `Content-Type`).
- **Security Headers & Strict CSP:**
  - Backend: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-XSS-Protection: 0`, `Cache-Control: no-store` on `/api/v1/auth`, `/api/v1/admin`, and `/api/v1/reports/shared/`, plus HSTS in production.
  - Frontend ([next.config.mjs](file:///Users/harsh/Desktop/Finsight-AI/frontend/next.config.mjs)): `Content-Security-Policy` enforcing `default-src 'self'`, `script-src 'self' 'unsafe-inline'` (production; `'unsafe-eval'` dev only), `img-src 'self' data: blob:`, `media-src 'self' blob:`, `worker-src 'self' blob:`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`.

## 4. Input Sanitization, XML Safety & Prompt-Injection Defenses
- **Ticker, Form & Reader XSS Checks:** `sanitize_ticker()` enforces `^[A-Z0-9.\-]{1,12}$`; `sanitize_plain_text()` strips control bytes and escapes HTML tags on user notes, questions, and uploaded transcripts. Frontend scan confirmed zero `dangerouslySetInnerHTML`, `innerHTML`, `eval(`, or `document.write` sinks across `frontend/src/`.
- **XML External Entity (XXE) Prevention:** SEC EDGAR Form 4 and 13F/13G XML parsing in [sec_edgar.py](file:///Users/harsh/Desktop/Finsight-AI/backend/app/providers/sec_edgar.py) uses `lxml.etree.XMLParser(resolve_entities=False, no_network=True, huge_tree=False)`.
- **Prompt-Injection Defense ([llm_factory.py](file:///Users/harsh/Desktop/Finsight-AI/backend/app/rag/llm_factory.py)):** Untrusted filing chunks, 8-K press releases, transcripts, and notes pass through `sanitize_untrusted_text()`, redacting role prefixes and override directives before bounded `<evidence>` prompt framing, while Python metrics verification strips unverified numeric claims.

## 5. Dependency & Repository Audits
- **Frontend Audit (`npm audit --audit-level=high`):** `found 0 vulnerabilities`.
- **Backend Audit (`pip-audit --progress-spinner off`):** Zero direct or fixable vulnerabilities. Four upstream advisories (`PYSEC-2026-4403`, `PYSEC-2026-4404`, `PYSEC-2026-4405`, `PYSEC-2026-4406`) affect transitive `orjson==3.13.0` (`LATEST: 3.13.0` on PyPI with no fix release published yet); FinSight AI never imports or calls `orjson` directly anywhere in `backend/app/`, and CI explicitly ignores those 4 unpatched upstream IDs while scanning all other Python packages.
- **Code & UI Verification:** `ruff check .` clean, `eslint src` clean, `tsc --noEmit` clean, `next build` clean (23/23 routes), `pytest -v` (`45 passed`), and full Playwright suite `phase0.spec.ts`..`phase9.spec.ts` (`33 passed`).
