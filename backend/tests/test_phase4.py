from datetime import UTC, datetime

import pytest
from httpx import ASGITransport, AsyncClient

from app.api.routes.market import compute_us_market_status
from app.main import create_app
from app.providers.base import TickerNotFoundError


def test_us_market_status_sessions():
    # Monday 14:30 UTC == 10:30 EST (or 09:30/10:30 EDT) -> OPEN
    open_dt = datetime(2026, 12, 7, 15, 0, tzinfo=UTC)
    res_open = compute_us_market_status(open_dt)
    assert res_open.session == "OPEN"
    assert res_open.is_open is True

    # Saturday -> CLOSED
    sat_dt = datetime(2026, 12, 5, 15, 0, tzinfo=UTC)
    res_sat = compute_us_market_status(sat_dt)
    assert res_sat.session == "CLOSED"
    assert res_sat.is_open is False


@pytest.mark.asyncio
async def test_market_prices_and_watchlist_non_us_rejection(monkeypatch):
    from app.api.routes import companies as companies_routes
    from app.api.routes import watchlist as watchlist_routes
    from app.db.session import get_db

    async def fake_db():
        yield None

    async def fake_resolve(ticker: str, db=None):
        if ticker.upper() == "RELIANCE":
            raise TickerNotFoundError("sec_edgar", "RELIANCE is not a US SEC-listed equity", 404)
        return ticker.upper(), "0000320193", "Apple Inc."

    monkeypatch.setattr(companies_routes.market_data_service.sec, "resolve_cik", fake_resolve)
    monkeypatch.setattr(watchlist_routes.market_data_service.sec, "resolve_cik", fake_resolve)

    app = create_app()
    app.dependency_overrides[get_db] = fake_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        m_resp = await client.get("/api/v1/market/status")
        assert m_resp.status_code == 200
        assert m_resp.json()["market"] == "US Equities (NYSE/NASDAQ)"

        p_resp = await client.get("/api/v1/companies/AAPL/prices?range=1Y")
        assert p_resp.status_code == 200
        assert p_resp.json()["bars"] == []
        assert p_resp.json()["notice"] is not None

        wl_bad = await client.post("/api/v1/watchlist", json={"ticker": "RELIANCE"})
        assert wl_bad.status_code == 404


@pytest.mark.asyncio
async def test_market_strip_endpoint(monkeypatch):
    from app.api.routes import market as market_routes
    from app.db.session import get_db
    from app.services.market_data import MarketStripItem, MarketStripResponse, MarketTerrainPoint

    async def fake_db():
        yield None

    now = datetime.now(UTC)
    sample = MarketStripResponse(
        mode="sec_fundamental_benchmarks",
        headline="SEC EDGAR XBRL Benchmark Terrain (Live Filings)",
        as_of=now,
        items=[
            MarketStripItem(
                id="sec-AAPL-gross_margin",
                symbol="AAPL",
                label="AAPL Gross Margin (FY2026 FY)",
                kind="fundamental_benchmark",
                value=48.79,
                unit="percent",
                delta_pct=48.79,
                source="sec_edgar_xbrl",
                feed_type="filing_fundamental",
                is_delayed=None,
                as_of=now,
                href="/company/AAPL",
            )
        ],
        terrain_series=[
            MarketTerrainPoint(
                label="AAPL Gross Margin",
                code="AAPL:GRO",
                elevation=0.9758,
                raw_value=48.79,
                unit="percent",
                source="sec_edgar_xbrl",
                as_of=now,
            )
        ],
        quote_notice=None,
    )

    async def fake_strip(db):
        return sample

    monkeypatch.setattr(market_routes.market_data_service, "get_market_strip", fake_strip)

    app = create_app()
    app.dependency_overrides[get_db] = fake_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/api/v1/market/strip")
        assert resp.status_code == 200
        body = resp.json()
        assert body["mode"] == "sec_fundamental_benchmarks"
        assert len(body["items"]) == 1
        assert body["terrain_series"][0]["code"] == "AAPL:GRO"

