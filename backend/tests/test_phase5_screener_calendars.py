from datetime import UTC, datetime

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import create_app


@pytest.mark.asyncio
async def test_screener_filters_and_sorting(monkeypatch):
    from app.api.routes import screener as screener_routes
    from app.db.session import get_db

    async def fake_db():
        yield None

    now = datetime.now(UTC)
    sample_rows = {
        "AAPL": screener_routes.ScreenerRow(
            ticker="AAPL",
            name="Apple Inc.",
            cik="0000320193",
            sic="3571",
            sic_description="Electronic Computers",
            fiscal_period="FY2026 FY",
            revenue_growth_yoy=15.0,
            gross_margin=48.8,
            operating_margin=33.0,
            net_margin=26.5,
            debt_to_equity=1.4,
            roe_average_equity=120.0,
            as_of=now,
        ),
        "MSFT": screener_routes.ScreenerRow(
            ticker="MSFT",
            name="Microsoft Corp.",
            cik="0000789019",
            sic="7372",
            sic_description="Prepackaged Software",
            fiscal_period="FY2026 FY",
            revenue_growth_yoy=17.8,
            gross_margin=69.5,
            operating_margin=45.0,
            net_margin=36.0,
            debt_to_equity=0.3,
            roe_average_equity=35.0,
            as_of=now,
        ),
    }

    async def fake_loader(sym: str, db):
        return sample_rows.get(sym), None

    monkeypatch.setattr(screener_routes, "_load_ticker_screener_row", fake_loader)

    app = create_app()
    app.dependency_overrides[get_db] = fake_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get(
            "/api/v1/screener?tickers=AAPL,MSFT&min_op_margin=40&max_debt_equity=0.5"
        )
        assert resp.status_code == 200
        body = resp.json()
        assert body["universe_count"] == 2
        assert body["matched_count"] == 1
        assert body["rows"][0]["ticker"] == "MSFT"


@pytest.mark.asyncio
async def test_earnings_and_economic_calendars_unconfigured(monkeypatch):
    from app.api.routes import market as market_routes
    from app.db.session import get_db

    async def fake_db():
        yield None

    async def fake_earnings(ticker: str, db=None):
        return [], None

    monkeypatch.setattr(market_routes.market_data_service, "get_earnings_with_fallback", fake_earnings)

    app = create_app()
    app.dependency_overrides[get_db] = fake_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        e_cal = await client.get("/api/v1/market/earnings-calendar?tickers=AAPL")
        assert e_cal.status_code == 200
        assert e_cal.json()["fmp_notice"] is not None

        ec_cal = await client.get("/api/v1/market/economic-calendar")
        assert ec_cal.status_code == 200
        assert ec_cal.json()["fred_notice"]["provider"] == "fred"
