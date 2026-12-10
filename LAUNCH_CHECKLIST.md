# FinSight AI Production Launch Checklist

## Verification Summary
- [x] **Favicon & App Icons:** Geometric SVG icon added at `frontend/src/app/icon.svg` (zero emojis).
- [x] **No Builder Badges:** Confirmed zero "Made with AI" or builder badges across all routes.
- [x] **Legal Pages Live:** `/privacy` (`Privacy Policy`) and `/terms` (`Terms and Conditions` with informational research disclaimer) live and linked in footer/sidebar.
- [x] **Deployment Blueprints Prepared:**
  - Backend + PostgreSQL (`pgvector`) + Redis: [render.yaml](file:///Users/harsh/Desktop/Finsight-AI/render.yaml)
  - Frontend (Next.js): [vercel.json](file:///Users/harsh/Desktop/Finsight-AI/frontend/vercel.json)
  - CI Pipeline (lint, typecheck, pytest, Next.js build, `pip-audit`, `npm audit`): [ci.yml](file:///Users/harsh/Desktop/Finsight-AI/.github/workflows/ci.yml)
- [ ] **Custom Domain & Live Production Env Vars (Account Action Required):**
  1. Connect your repository to **Render** (`render.yaml`) and set `SEC_EDGAR_USER_AGENT`, `FMP_API_KEY`, `GEMINI_API_KEY` (or `OPENAI_API_KEY`/`ANTHROPIC_API_KEY`), and `CORS_ORIGINS` (`https://yourdomain.com`).
  2. Connect `frontend/` to **Vercel**, set `NEXT_PUBLIC_API_URL` to your Render backend URL, and attach your custom domain DNS records (`A`/`CNAME`) in Vercel Domains.
  3. Enable `vector` extension (`alembic upgrade head`) on production Postgres during initial deploy.
