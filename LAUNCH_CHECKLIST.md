# FinSight AI Production Launch Checklist

## Verified Code & Platform Readiness
- [x] **Favicon & App Icons:** Geometric SVG brand mark at [icon.svg](file:///Users/harsh/Desktop/Finsight-AI/frontend/src/app/icon.svg) (zero emojis).
- [x] **No Builder Badges or Dead UI:** Zero "Made with AI" badges, zero `href="#"` placeholders, and zero em dashes across all `frontend/src/` copy.
- [x] **Legal & Attribution Pages Live:** `/privacy` ([Privacy Policy](file:///Users/harsh/Desktop/Finsight-AI/frontend/src/app/privacy/page.tsx)), `/terms` ([Terms & Conditions](file:///Users/harsh/Desktop/Finsight-AI/frontend/src/app/terms/page.tsx) with informational research disclaimer), `/status` / `/providers` ([Data Sources & Limits](file:///Users/harsh/Desktop/Finsight-AI/frontend/src/app/providers/page.tsx)), and `/credits` ([Media & Data Credits](file:///Users/harsh/Desktop/Finsight-AI/frontend/src/app/credits/page.tsx)).
- [x] **SEO & Social Metadata Ready:** [robots.ts](file:///Users/harsh/Desktop/Finsight-AI/frontend/src/app/robots.ts) (`/robots.txt`), [sitemap.ts](file:///Users/harsh/Desktop/Finsight-AI/frontend/src/app/sitemap.ts) (`/sitemap.xml`), [opengraph-image.tsx](file:///Users/harsh/Desktop/Finsight-AI/frontend/src/app/opengraph-image.tsx) (`/opengraph-image`), and per-ticker metadata ([company/[ticker]/layout.tsx](file:///Users/harsh/Desktop/Finsight-AI/frontend/src/app/company/%5Bticker%5D/layout.tsx)).
- [x] **Performance & WCAG AA Verified:** Production `next build` passes cleanly; Lighthouse desktop measured `94 Performance / 100 Accessibility / 96 Best Practices / 100 SEO` on `/` and `98 / 100 / 96 / 100` on `/company/AAPL`.
- [x] **Security Hardening Verified:** Strict CSP (`next.config.mjs`), Argon2id passwords, HS256 JWT HttpOnly cookies, XXE-safe XML parsing, Redis API/LLM/Auth/Share/Alert rate limiting, prompt-injection sanitization, `no-store` headers on private routes, zero leaked secrets in Git history, and written [SECURITY_AUDIT.md](file:///Users/harsh/Desktop/Finsight-AI/SECURITY_AUDIT.md).
- [x] **Deployment & CI Blueprints:**
  - Backend + PostgreSQL (`pgvector`) + Redis: [render.yaml](file:///Users/harsh/Desktop/Finsight-AI/render.yaml)
  - Frontend (Next.js on Vercel): [vercel.json](file:///Users/harsh/Desktop/Finsight-AI/frontend/vercel.json)
  - Environment template: [.env.example](file:///Users/harsh/Desktop/Finsight-AI/.env.example)
  - GitHub Actions CI (`backend` with Postgres/Redis + `frontend` + `e2e` Playwright smoke): [ci.yml](file:///Users/harsh/Desktop/Finsight-AI/.github/workflows/ci.yml)

## External Hosting & Account Actions (User Operator Steps)
- [ ] **Custom Domain & DNS:** Connect your domain in Vercel Domains (`A` / `CNAME`), set `NEXT_PUBLIC_SITE_URL=https://yourdomain.com` and `FRONTEND_URL=https://yourdomain.com`.
- [ ] **Production Backend Deployment (Render):** Connect repo via [render.yaml](file:///Users/harsh/Desktop/Finsight-AI/render.yaml), configure real `SEC_EDGAR_USER_AGENT`, `FMP_API_KEY`, `FRED_API_KEY`, `GEMINI_API_KEY` (or `OPENAI_API_KEY` / `ANTHROPIC_API_KEY`), `CORS_ORIGINS=https://yourdomain.com`, optional `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, optional `SMTP_*`, and verify `alembic upgrade head` completes against managed Postgres (`pgvector`).
- [ ] **Push Latest Main Branch:** Push Phases 1-10 commits to `origin/main` so GitHub Actions CI (`backend`, `frontend`, `e2e`) executes and turns green remotely.
