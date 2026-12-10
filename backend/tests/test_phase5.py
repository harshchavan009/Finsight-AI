from datetime import UTC, datetime

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import create_app
from app.providers.schemas import (
    CompanyProfile,
    DataProvenance,
    FinancialStatement,
    StatementLineItem,
    TranscriptDocument,
)
from app.services.analysis import _extract_highlights, build_statements_analysis


def _inc_stmt(fy: int, fp: str, end: str, rev: float, gp: float, op: float, ni: float) -> FinancialStatement:
    return FinancialStatement(
        ticker="AAPL",
        statement_type="income_statement",
        period_type="annual" if fp == "FY" else "quarterly",
        fiscal_year=fy,
        fiscal_period=fp,
        period_end=end,
        currency="USD",
        items=[
            StatementLineItem(key="revenue", label="Revenue", value=rev, currency="USD", unit="USD"),
            StatementLineItem(key="gross_profit", label="Gross Profit", value=gp, currency="USD", unit="USD"),
            StatementLineItem(key="operating_income", label="Operating Income", value=op, currency="USD", unit="USD"),
            StatementLineItem(key="net_income", label="Net Income", value=ni, currency="USD", unit="USD"),
        ],
        provenance=DataProvenance(source="sec_edgar_xbrl", as_of=datetime.now(UTC)),
    )


def test_extract_highlights_qa_and_outlook():
    sample = (
        "CEO Remarks: We delivered record revenue growth and strong operating margin expansion this quarter.\n"
        "Guidance: Looking ahead to next quarter, management expects gross margin between 46% and 47%.\n"
        "Analyst Q: Can you discuss tariff headwinds and supply chain uncertainty heading into fiscal 2027?\n"
        "CFO: We monitor macro inflation and tariff pressure closely across regions."
    )
    commentary, outlook, questions, concerns = _extract_highlights(
        sample, "user_upload:Q4", None
    )
    assert len(commentary) >= 1
    assert len(outlook) >= 1
    assert len(questions) >= 1
    assert len(concerns) >= 1
    assert questions[0].source_label == "user_upload:Q4"


@pytest.mark.asyncio
async def test_statements_analysis_trend_series(monkeypatch):
    from app.services import analysis as analysis_mod

    async def fake_resolve(ticker: str, db=None):
        return ticker.upper(), "0000320193", "Apple Inc."

    async def fake_get_stmts(ticker: str, statement_type: str, period_type: str, db=None):
        return [
            _inc_stmt(2025, "FY", "2025-09-27", 200.0, 100.0, 60.0, 50.0),
            _inc_stmt(2024, "FY", "2024-09-28", 160.0, 72.0, 40.0, 32.0),
        ]

    monkeypatch.setattr(analysis_mod.market_data_service.sec, "resolve_cik", fake_resolve)
    monkeypatch.setattr(analysis_mod.market_data_service, "get_statements", fake_get_stmts)

    res = await build_statements_analysis("AAPL", "income_statement", "annual", db=None)  # type: ignore[arg-type]
    assert len(res.trend_series) == 2
    assert res.trend_series[0].period_end == "2024-09-28"
    assert res.trend_series[1].revenue_growth_pct == pytest.approx(25.0)
    assert res.trend_series[1].gross_margin_pct == pytest.approx(50.0)


@pytest.mark.asyncio
async def test_phase5_endpoints(monkeypatch):
    from app.api.routes import companies as companies_routes
    from app.db.session import get_db
    from app.services import analysis as analysis_mod

    async def fake_db():
        yield None

    async def fake_resolve(ticker: str, db=None):
        return ticker.upper(), "0000320193", "Apple Inc."

    async def fake_profile(ticker: str, db=None):
        return CompanyProfile(
            ticker=ticker.upper(),
            name=f"{ticker.upper()} Inc.",
            cik="0000320193",
            sic="3571",
            sic_description="Electronic Computers",
            provenance=DataProvenance(source="sec_edgar_submissions", as_of=datetime.now(UTC)),
        )

    async def fake_sic_peers(sic, db=None, exclude_ticker="", limit=4):
        return [{"ticker": "HPQ", "cik": "0000047217", "name": "HP INC", "sic": "3571"}]

    async def fake_stmts(ticker: str, statement_type: str, period_type: str, db=None):
        if statement_type == "income_statement":
            return [_inc_stmt(2025, "FY", "2025-09-27", 200.0, 100.0, 60.0, 50.0)]
        return []

    async def fake_quote(_t: str):
        return None, None

    async def fake_release(*_a, **_kw):
        return TranscriptDocument(
            ticker="AAPL",
            source_type="edgar_exhibit_99_1",
            source_url="https://www.sec.gov/Archives/edgar/data/320193/ex99-1.htm",
            report_date="2026-10-29",
            content="Apple today announced record revenue growth and strong operating performance. Management expects continued momentum next quarter.",
            provenance=DataProvenance(source="sec_edgar_8k_exhibit_99_1", as_of=datetime.now(UTC)),
        )

    monkeypatch.setattr(analysis_mod.market_data_service.sec, "resolve_cik", fake_resolve)
    monkeypatch.setattr(analysis_mod.market_data_service.sec, "get_company_profile", fake_profile)
    monkeypatch.setattr(analysis_mod.market_data_service.sec, "get_sic_peers", fake_sic_peers)
    monkeypatch.setattr(analysis_mod.market_data_service.sec, "get_financial_statements", fake_stmts)
    monkeypatch.setattr(analysis_mod.market_data_service, "get_quote_with_notice", fake_quote)
    monkeypatch.setattr(
        analysis_mod.market_data_service, "get_earnings_release_or_transcript", fake_release
    )
    monkeypatch.setattr(companies_routes.market_data_service.sec, "resolve_cik", fake_resolve)

    app = create_app()
    app.dependency_overrides[get_db] = fake_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        peers_resp = await client.get("/api/v1/companies/AAPL/peers")
        assert peers_resp.status_code == 200
        assert peers_resp.json()["discovery_source"] == "sec_edgar_sic"
        assert len(peers_resp.json()["peers"]) == 2
