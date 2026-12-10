import asyncio
from datetime import UTC, datetime

import httpx
import pytest
from httpx import ASGITransport, AsyncClient

from app.core.cache_utils import SingleFlightCache
from app.core.config import Settings
from app.main import create_app
from app.providers.alpha_vantage import AlphaVantageProvider
from app.providers.base import (
    ProviderNotConfiguredError,
    ProviderRateLimitError,
    ProviderUnavailableError,
    TickerNotFoundError,
)
from app.providers.fmp import FmpProvider
from app.providers.schemas import (
    CompanyProfile,
    DataProvenance,
    FilingMetadata,
)
from app.providers.sec_edgar import SecEdgarProvider


def test_sec_xbrl_normalization_amendment_and_missing_fields():
    facts = {
        "facts": {
            "us-gaap": {
                "Revenues": {
                    "units": {
                        "USD": [
                            {
                                "start": "2024-01-01",
                                "end": "2024-12-31",
                                "val": 1000.0,
                                "fy": 2024,
                                "fp": "FY",
                                "form": "10-K",
                                "filed": "2025-02-01",
                                "accn": "0001-25-000001",
                            },
                            {
                                "start": "2024-01-01",
                                "end": "2024-12-31",
                                "val": 1050.0,
                                "fy": 2024,
                                "fp": "FY",
                                "form": "10-K/A",
                                "filed": "2025-03-01",
                                "accn": "0001-25-000002",
                            },
                        ]
                    }
                }
            }
        }
    }

    stmts = SecEdgarProvider.normalize_company_facts(
        ticker="TEST",
        facts_raw=facts,
        statement_type="income_statement",
        period_type="annual",
    )
    assert len(stmts) == 1
    stmt = stmts[0]
    assert stmt.is_amended is True
    assert stmt.accession_number == "0001-25-000002"
    rev_item = next(i for i in stmt.items if i.key == "revenue")
    assert rev_item.value == 1050.0
    net_income_item = next(i for i in stmt.items if i.key == "net_income")
    assert net_income_item.value is None


def test_sec_xbrl_ytd_to_standalone_quarterly_derivation():
    facts = {
        "facts": {
            "us-gaap": {
                "Revenues": {
                    "units": {
                        "USD": [
                            {
                                "start": "2025-01-01",
                                "end": "2025-03-31",
                                "val": 100.0,
                                "fy": 2025,
                                "fp": "Q1",
                                "form": "10-Q",
                                "filed": "2025-05-01",
                                "accn": "0001-25-000010",
                            },
                            {
                                "start": "2025-01-01",
                                "end": "2025-06-30",
                                "val": 250.0,
                                "fy": 2025,
                                "fp": "Q2",
                                "form": "10-Q",
                                "filed": "2025-08-01",
                                "accn": "0001-25-000020",
                            },
                            {
                                "start": "2025-04-01",
                                "end": "2025-06-30",
                                "val": 150.0,
                                "fy": 2025,
                                "fp": "Q2",
                                "form": "10-Q",
                                "filed": "2025-08-01",
                                "accn": "0001-25-000020",
                            },
                            {
                                "start": "2025-01-01",
                                "end": "2025-09-30",
                                "val": 420.0,
                                "fy": 2025,
                                "fp": "Q3",
                                "form": "10-Q",
                                "filed": "2025-11-01",
                                "accn": "0001-25-000030",
                            },
                            {
                                "start": "2025-01-01",
                                "end": "2025-12-31",
                                "val": 600.0,
                                "fy": 2025,
                                "fp": "FY",
                                "form": "10-K",
                                "filed": "2026-02-15",
                                "accn": "0001-26-000001",
                            },
                        ]
                    }
                },
                "NetCashProvidedByUsedInOperatingActivities": {
                    "units": {
                        "USD": [
                            {
                                "start": "2025-01-01",
                                "end": "2025-03-31",
                                "val": 30.0,
                                "fy": 2025,
                                "fp": "Q1",
                                "form": "10-Q",
                                "filed": "2025-05-01",
                                "accn": "0001-25-000010",
                            },
                            {
                                "start": "2025-01-01",
                                "end": "2025-06-30",
                                "val": 75.0,
                                "fy": 2025,
                                "fp": "Q2",
                                "form": "10-Q",
                                "filed": "2025-08-01",
                                "accn": "0001-25-000020",
                            },
                            {
                                "start": "2025-01-01",
                                "end": "2025-09-30",
                                "val": 120.0,
                                "fy": 2025,
                                "fp": "Q3",
                                "form": "10-Q",
                                "filed": "2025-11-01",
                                "accn": "0001-25-000030",
                            },
                            {
                                "start": "2025-01-01",
                                "end": "2025-12-31",
                                "val": 180.0,
                                "fy": 2025,
                                "fp": "FY",
                                "form": "10-K",
                                "filed": "2026-02-15",
                                "accn": "0001-26-000001",
                            },
                        ]
                    }
                },
            }
        }
    }

    cf = SecEdgarProvider.normalize_company_facts(
        ticker="TEST",
        facts_raw=facts,
        statement_type="cash_flow",
        period_type="quarterly",
    )
    # Expect Q4 (60), Q3 (45), Q2 (45), Q1 (30)
    by_end = {s.period_end: s for s in cf}
    assert next(i for i in by_end["2025-03-31"].items if i.key == "operating_cash_flow").value == 30.0
    assert next(i for i in by_end["2025-06-30"].items if i.key == "operating_cash_flow").value == 45.0
    assert next(i for i in by_end["2025-09-30"].items if i.key == "operating_cash_flow").value == 45.0
    assert next(i for i in by_end["2025-12-31"].items if i.key == "operating_cash_flow").value == 60.0


def test_sec_xbrl_comparative_fy_stamp_does_not_corrupt_q4():
    # Mirrors real SEC XBRL where FY2026 Q3 10-Q stamps fy=2026 on FY2025 comparative facts
    facts = {
        "facts": {
            "us-gaap": {
                "Revenues": {
                    "units": {
                        "USD": [
                            {
                                "start": "2024-01-29",
                                "end": "2024-10-27",
                                "val": 91166.0,
                                "fy": 2025,
                                "fp": "Q3",
                                "form": "10-Q",
                                "filed": "2024-11-20",
                                "accn": "a1",
                            },
                            {
                                "start": "2024-01-29",
                                "end": "2025-01-26",
                                "val": 130497.0,
                                "fy": 2025,
                                "fp": "FY",
                                "form": "10-K",
                                "filed": "2025-02-26",
                                "accn": "a2",
                            },
                            {
                                "start": "2025-01-27",
                                "end": "2025-10-26",
                                "val": 147811.0,
                                "fy": 2026,
                                "fp": "Q3",
                                "form": "10-Q",
                                "filed": "2025-11-19",
                                "accn": "a3",
                            },
                            {
                                "start": "2025-01-27",
                                "end": "2026-01-25",
                                "val": 215938.0,
                                "fy": 2026,
                                "fp": "FY",
                                "form": "10-K",
                                "filed": "2026-02-25",
                                "accn": "a4",
                            },
                            # Comparative 9M 2026 entry stamped with fy=2027 in FY2027 Q3 10-Q
                            {
                                "start": "2026-01-26",
                                "end": "2026-10-25",
                                "val": 293681.0,
                                "fy": 2027,
                                "fp": "Q3",
                                "form": "10-Q",
                                "filed": "2026-12-09",
                                "accn": "a5",
                            },
                        ]
                    }
                }
            }
        }
    }
    stmts = SecEdgarProvider.normalize_company_facts(
        ticker="NVDA",
        facts_raw=facts,
        statement_type="income_statement",
        period_type="quarterly",
    )
    by_end = {s.period_end: s for s in stmts}
    q4_2026 = next(i for i in by_end["2026-01-25"].items if i.key == "revenue").value
    assert q4_2026 == pytest.approx(215938.0 - 147811.0)
    assert q4_2026 == pytest.approx(68127.0)


@pytest.mark.asyncio
async def test_single_flight_coalescing(monkeypatch):
    from app.core import cache_utils

    async def no_redis_get(_key):
        return None

    async def no_redis_set(_key, _val, _ttl):
        return None

    monkeypatch.setattr(cache_utils, "cache_get_json", no_redis_get)
    monkeypatch.setattr(cache_utils, "cache_set_json", no_redis_set)

    sf = SingleFlightCache()
    calls = 0

    async def slow_fetch():
        nonlocal calls
        calls += 1
        await asyncio.sleep(0.05)
        return {"ok": True}

    results = await asyncio.gather(*[sf.get_or_fetch("k1", 60, slow_fetch) for _ in range(10)])
    assert calls == 1
    assert all(r == {"ok": True} for r in results)


@pytest.mark.asyncio
async def test_unconfigured_providers_raise_explicitly():
    settings = Settings(fmp_api_key="", alpha_vantage_api_key="")
    fmp = FmpProvider(settings=settings)
    av = AlphaVantageProvider(settings=settings)

    with pytest.raises(ProviderNotConfiguredError):
        await fmp.get_quote("AAPL")

    with pytest.raises(ProviderNotConfiguredError):
        await av.get_quote("AAPL")


@pytest.mark.asyncio
async def test_fmp_error_statuses_and_circuit_breaker(monkeypatch):
    settings = Settings(fmp_api_key="test-key")
    fmp = FmpProvider(settings=settings)

    class MockResp:
        def __init__(self, status_code: int, payload: object):
            self.status_code = status_code
            self._payload = payload

        def json(self):
            return self._payload

    class MockClient:
        def __init__(self, status_code: int):
            self.status_code = status_code

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, *_args, **_kwargs):
            return MockResp(self.status_code, {})

    monkeypatch.setattr(httpx, "AsyncClient", lambda **_kw: MockClient(403))
    with pytest.raises(ProviderUnavailableError):
        await fmp._request("quote", {"symbol": "AAPL"})

    async def noop_sleep(*_a, **_kw):
        return None

    monkeypatch.setattr(httpx, "AsyncClient", lambda **_kw: MockClient(429))
    monkeypatch.setattr(asyncio, "sleep", noop_sleep)
    with pytest.raises(ProviderRateLimitError):
        await fmp._request("quote", {"symbol": "AAPL"})
    assert fmp.breaker.state == "open"


@pytest.mark.asyncio
async def test_company_snapshot_and_non_us_ticker_404(monkeypatch):
    from app.api.routes import companies as companies_routes
    from app.api.routes import tickers as tickers_routes
    from app.db.session import get_db

    async def fake_db():
        yield None

    async def fake_search(query: str, db=None, limit: int = 12):
        if query.upper() == "RELIANCE":
            return []
        return [
            {
                "ticker": "AAPL",
                "cik": "0000320193",
                "name": "Apple Inc.",
                "exchange": "Nasdaq",
                "source": "sec_edgar",
            }
        ]

    async def fake_profile(ticker: str, db=None):
        if ticker.upper() == "RELIANCE":
            raise TickerNotFoundError("sec_edgar", "Ticker 'RELIANCE' not found in US SEC EDGAR", 404)
        return CompanyProfile(
            ticker="AAPL",
            name="Apple Inc.",
            cik="0000320193",
            exchange="Nasdaq",
            provenance=DataProvenance(source="sec_edgar_submissions", as_of=datetime.now(UTC)),
        )

    async def fake_filings(ticker: str, limit: int = 12, db=None):
        return [
            FilingMetadata(
                ticker="AAPL",
                cik="0000320193",
                accession_number="0000320193-25-000001",
                form="10-K",
                filing_date="2025-11-01",
                sec_url="https://www.sec.gov/Archives/edgar/data/320193/000032019325000001/aapl.htm",
                provenance=DataProvenance(source="sec_edgar_submissions", as_of=datetime.now(UTC)),
            )
        ]

    async def fake_stmts(*_args, **_kwargs):
        return []

    monkeypatch.setattr(tickers_routes.market_data_service.sec, "search_tickers", fake_search)
    monkeypatch.setattr(companies_routes.market_data_service.sec, "get_company_profile", fake_profile)
    monkeypatch.setattr(companies_routes.market_data_service.sec, "get_filings", fake_filings)
    monkeypatch.setattr(companies_routes.market_data_service.sec, "get_financial_statements", fake_stmts)

    app = create_app()
    app.dependency_overrides[get_db] = fake_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        rel_search = await client.get("/api/v1/tickers/search?q=RELIANCE")
        assert rel_search.status_code == 200
        assert rel_search.json()["count"] == 0
        assert "SEC-listed" in rel_search.json()["notice"]

        rel_snap = await client.get("/api/v1/companies/RELIANCE/snapshot")
        assert rel_snap.status_code == 404

        aapl_snap = await client.get("/api/v1/companies/AAPL/snapshot")
        assert aapl_snap.status_code == 200
        body = aapl_snap.json()
        assert body["ticker"] == "AAPL"
        assert body["quote"] is None
        assert body["quote_notice"] is not None
