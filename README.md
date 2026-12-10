# FinSight AI

**Transform Financial Data into Actionable Intelligence.**

FinSight AI is an autonomous financial and earnings analyst web application built for US equities research.

## Core Principles

- **Live Provider Data Only:** Every displayed number comes from a live data provider (SEC EDGAR, FMP, optional Alpha Vantage) or PostgreSQL records populated by real ingestion jobs.
- **Honest Capability & Error States:** Missing API keys, rate-limited endpoints, or plan-restricted endpoints surface explicit error or empty states naming the cause.
- **Full Provenance:** Every figure displays its source and "as of" timestamp, and quotes indicate real-time vs. delayed status as reported by the provider.
- **Deterministic Calculations:** All financial calculations run in pure Python (`backend/app/metrics/`) with unit tests. LLMs only interpret verified results.

## Local Development

1. Copy `.env.example` to `.env` and configure `SEC_EDGAR_USER_AGENT` and any optional API keys (`FMP_API_KEY`, `GEMINI_API_KEY`, etc.).
2. Start infrastructure and services with Docker Compose:
   ```bash
   docker compose up -d
   ```
3. Open:
   - Frontend: `http://localhost:3000`
   - Provider Status Page: `http://localhost:3000/providers`
   - Backend Health: `http://localhost:8000/api/v1/health`

*Disclaimer: FinSight AI produces informational research only and does not constitute investment advice.*
