from datetime import UTC, datetime

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import create_app


@pytest.mark.asyncio
async def test_reports_library_and_revocable_share_token_routes(monkeypatch):
    from app.api.routes import agents as agents_routes
    from app.api.routes import reports as reports_routes
    from app.db.session import get_db
    from app.reports.service import ReportShareDTO, StructuredResearchReport

    async def fake_db():
        yield None

    now = datetime.now(UTC)
    sample_report = StructuredResearchReport(
        report_id="rpt_abc123",
        ticker="AAPL",
        company_name="Apple Inc.",
        version=2,
        title="Apple Inc. (AAPL) Equity Research Report",
        agent_run_id="run_123",
        generated_at=now,
        verification_passed=True,
        verified_claims_count=4,
        removed_claims_count=0,
    )

    revoked_flag = {"revoked": False}

    async def fake_list_reports(db, ticker=None):
        return [sample_report]

    async def fake_create_share(report_id: str, db):
        return ReportShareDTO(
            share_id=10,
            report_id=report_id,
            token_hint="secret...1234",
            is_revoked=False,
            expires_at=now,
            created_at=now,
            share_token="secret_tok_1234",
            share_path="/reports/shared/secret_tok_1234",
        )

    async def fake_get_by_token(token: str, db):
        if revoked_flag["revoked"] or token != "secret_tok_1234":
            return None
        return sample_report

    async def fake_revoke(report_id: str, share_id: int, db):
        revoked_flag["revoked"] = True
        return True

    async def fake_all_runs(db):
        return []

    monkeypatch.setattr(reports_routes, "list_all_reports", fake_list_reports)
    monkeypatch.setattr(reports_routes, "create_report_share", fake_create_share)
    monkeypatch.setattr(reports_routes, "get_report_by_share_token", fake_get_by_token)
    monkeypatch.setattr(reports_routes, "revoke_report_share", fake_revoke)
    monkeypatch.setattr(agents_routes, "list_all_runs", fake_all_runs)

    app = create_app()
    app.dependency_overrides[get_db] = fake_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        r_runs = await client.get("/api/v1/agents/runs")
        assert r_runs.status_code == 200

        r_lib = await client.get("/api/v1/reports")
        assert r_lib.status_code == 200
        assert r_lib.json()[0]["version"] == 2

        r_share = await client.post("/api/v1/reports/rpt_abc123/share")
        assert r_share.status_code == 201
        tok = r_share.json()["share_token"]

        r_pub = await client.get(f"/api/v1/reports/shared/{tok}")
        assert r_pub.status_code == 200
        assert r_pub.json()["report_id"] == "rpt_abc123"

        r_pdf = await client.get(f"/api/v1/reports/shared/{tok}/pdf")
        assert r_pdf.status_code == 200
        assert r_pdf.headers["content-type"] == "application/pdf"

        r_del = await client.delete("/api/v1/reports/rpt_abc123/shares/10")
        assert r_del.status_code == 204

        r_revoked = await client.get(f"/api/v1/reports/shared/{tok}")
        assert r_revoked.status_code == 404
