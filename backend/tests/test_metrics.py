from datetime import UTC, datetime

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import create_app
from app.metrics.calculator import (
    calc_current_ratio,
    calc_debt_to_equity,
    calc_diluted_eps_growth,
    calc_ebitda_margin,
    calc_ev_to_ebitda,
    calc_free_cash_flow,
    calc_gross_margin,
    calc_interest_coverage,
    calc_net_margin,
    calc_operating_margin,
    calc_pe_ratio,
    calc_revenue_growth,
    calc_roe_average_equity,
    calc_working_capital,
)
from app.metrics.schemas import MetricInputRef
from app.metrics.service import compute_company_metrics
from app.providers.schemas import (
    DataProvenance,
    FinancialStatement,
    NormalizedQuote,
    StatementLineItem,
)


def _stmt(
    stmt_type: str,
    fy: int,
    period_end: str,
    values: dict[str, float | None],
    currency: str = "USD",
) -> FinancialStatement:
    return FinancialStatement(
        ticker="TEST",
        statement_type=stmt_type,  # type: ignore[arg-type]
        period_type="annual",
        fiscal_year=fy,
        fiscal_period="FY",
        period_end=period_end,
        filed_date=f"{fy + 1}-02-01",
        accession_number=f"0001-{fy}-000001",
        currency=currency,
        items=[
            StatementLineItem(
                key=k,
                label=k,
                value=v,
                currency=currency,
                unit=currency,
                concept=f"us-gaap:{k}",
                filed_date=f"{fy + 1}-02-01",
                accession_number=f"0001-{fy}-000001",
            )
            for k, v in values.items()
        ],
        provenance=DataProvenance(source="sec_edgar_xbrl", as_of=datetime.now(UTC)),
    )


def test_all_14_metrics_happy_path():
    assert calc_revenue_growth(120.0, 100.0).value == pytest.approx(20.0)
    assert calc_gross_margin(60.0, 120.0).value == pytest.approx(50.0)
    assert calc_gross_margin(None, 120.0, 60.0).value == pytest.approx(50.0)
    assert calc_operating_margin(30.0, 120.0).value == pytest.approx(25.0)
    assert calc_net_margin(24.0, 120.0).value == pytest.approx(20.0)
    assert calc_ebitda_margin(30.0, 6.0, 120.0).value == pytest.approx(30.0)
    assert calc_current_ratio(200.0, 100.0).value == pytest.approx(2.0)
    assert calc_debt_to_equity(50.0, 100.0).value == pytest.approx(0.5)
    assert calc_debt_to_equity(None, 100.0, 10.0, 40.0).value == pytest.approx(0.5)
    assert calc_roe_average_equity(24.0, 100.0, 140.0).value == pytest.approx(20.0)
    assert calc_free_cash_flow(45.0, 15.0).value == pytest.approx(30.0)
    assert calc_free_cash_flow(45.0, -15.0).value == pytest.approx(30.0)
    assert calc_working_capital(200.0, 100.0).value == pytest.approx(100.0)
    assert calc_interest_coverage(30.0, 5.0).value == pytest.approx(6.0)
    assert calc_diluted_eps_growth(2.5, 2.0).value == pytest.approx(25.0)
    assert calc_pe_ratio(50.0, 2.5).value == pytest.approx(20.0)
    ev_ebitda = calc_ev_to_ebitda(300.0, 50.0, 20.0, 30.0, 6.0, short_term_investments=10.0)
    # EV = 300 + 50 - 30 = 320; EBITDA = 36 -> 8.888889
    assert ev_ebitda.status == "ok"
    assert ev_ebitda.value == pytest.approx(320.0 / 36.0, rel=1e-5)


def test_zero_denominator_edge_cases():
    assert calc_revenue_growth(100.0, 0.0).status == "undefined"
    assert calc_gross_margin(10.0, 0.0).status == "undefined"
    assert calc_operating_margin(10.0, 0.0).status == "undefined"
    assert calc_net_margin(10.0, 0.0).status == "undefined"
    assert calc_ebitda_margin(10.0, 2.0, 0.0).status == "undefined"
    assert calc_current_ratio(100.0, 0.0).status == "undefined"
    assert calc_debt_to_equity(50.0, 0.0).status == "undefined"
    assert calc_roe_average_equity(10.0, 0.0, 0.0).status == "undefined"
    assert calc_interest_coverage(30.0, 0.0).status == "undefined"
    assert calc_diluted_eps_growth(1.0, 0.0).status == "undefined"
    assert calc_pe_ratio(50.0, 0.0).status == "undefined"
    assert calc_ev_to_ebitda(300.0, 50.0, 20.0, -5.0, 5.0).status == "undefined"


def test_negative_earnings_and_negative_equity_edge_cases():
    # Negative earnings: net margin and ROE are valid negative numbers, P/E is undefined
    nm = calc_net_margin(-20.0, 100.0)
    assert nm.status == "ok"
    assert nm.value == pytest.approx(-20.0)

    roe_neg_ni = calc_roe_average_equity(-20.0, 100.0, 100.0)
    assert roe_neg_ni.status == "ok"
    assert roe_neg_ni.value == pytest.approx(-20.0)

    pe_neg = calc_pe_ratio(50.0, -1.5)
    assert pe_neg.status == "undefined"

    eps_neg_prior = calc_diluted_eps_growth(1.0, -0.5)
    assert eps_neg_prior.status == "undefined"

    # Negative equity: D/E and ROE are undefined
    de_neg = calc_debt_to_equity(50.0, -25.0)
    assert de_neg.status == "undefined"
    roe_neg_eq = calc_roe_average_equity(10.0, -20.0, -10.0)
    assert roe_neg_eq.status == "undefined"


def test_missing_fields_and_mixed_currencies():
    assert calc_free_cash_flow(100.0, None).status == "insufficient_data"
    assert calc_working_capital(None, 50.0).status == "insufficient_data"
    assert calc_ev_to_ebitda(None, 50.0, 20.0, 30.0, 5.0).status == "insufficient_data"

    usd_ref = MetricInputRef(name="rev_curr", value=120.0, unit="USD", source="sec_edgar_xbrl")
    eur_ref = MetricInputRef(name="rev_prev", value=100.0, unit="EUR", source="sec_edgar_xbrl")
    mixed = calc_revenue_growth(usd_ref, eur_ref)
    assert mixed.status == "insufficient_data"
    assert "Mixed" in (mixed.reason or "")


def test_compute_company_metrics_bundle_with_and_without_quote():
    inc_2025 = _stmt(
        "income_statement",
        2025,
        "2025-12-31",
        {
            "revenue": 200.0,
            "cost_of_revenue": 80.0,
            "gross_profit": 120.0,
            "operating_income": 50.0,
            "interest_expense": 5.0,
            "net_income": 40.0,
            "eps_diluted": 4.0,
            "depreciation_amortization": 10.0,
        },
    )
    inc_2024 = _stmt(
        "income_statement",
        2024,
        "2024-12-31",
        {"revenue": 160.0, "eps_diluted": 3.2},
    )
    bal_2025 = _stmt(
        "balance_sheet",
        2025,
        "2025-12-31",
        {
            "cash_and_equivalents": 30.0,
            "short_term_investments": 10.0,
            "current_assets": 100.0,
            "current_liabilities": 50.0,
            "short_term_debt": 10.0,
            "long_term_debt": 40.0,
            "stockholders_equity": 110.0,
            "shares_outstanding": 10.0,
        },
    )
    bal_2024 = _stmt("balance_sheet", 2024, "2024-12-31", {"stockholders_equity": 90.0})
    cf_2025 = _stmt(
        "cash_flow",
        2025,
        "2025-12-31",
        {"operating_cash_flow": 60.0, "capital_expenditures": 15.0},
    )

    bundle_no_quote = compute_company_metrics(
        ticker="TEST",
        period_type="annual",
        income_statements=[inc_2025, inc_2024],
        balance_sheets=[bal_2025, bal_2024],
        cashflow_statements=[cf_2025],
        quote=None,
    )
    by_id = {m.metric_id: m for m in bundle_no_quote.metrics}
    assert len(bundle_no_quote.metrics) == 14
    assert by_id["revenue_growth_yoy"].value == pytest.approx(25.0)
    assert by_id["roe"].value == pytest.approx(40.0)  # 40 / ((90 + 110)/2) = 40%
    assert by_id["pe_ratio"].status == "insufficient_data"
    assert by_id["ev_to_ebitda"].status == "insufficient_data"

    quote = NormalizedQuote(
        ticker="TEST",
        price=80.0,
        market_cap=800.0,
        provenance=DataProvenance(
            source="fmp_quote",
            as_of=datetime.now(UTC),
            is_delayed=True,
            feed_type="delayed",
            currency="USD",
        ),
    )
    bundle_with_quote = compute_company_metrics(
        ticker="TEST",
        period_type="annual",
        income_statements=[inc_2025, inc_2024],
        balance_sheets=[bal_2025, bal_2024],
        cashflow_statements=[cf_2025],
        quote=quote,
    )
    by_id_q = {m.metric_id: m for m in bundle_with_quote.metrics}
    assert by_id_q["pe_ratio"].value == pytest.approx(20.0)
    # EV = 800 + 50 - (30 + 10) = 810; EBITDA = 50 + 10 = 60 -> 13.5
    assert by_id_q["ev_to_ebitda"].value == pytest.approx(13.5)


@pytest.mark.asyncio
async def test_metrics_api_endpoint(monkeypatch):
    from app.api.routes import companies as companies_routes
    from app.db.session import get_db

    async def fake_db():
        yield None

    async def fake_resolve(ticker: str, db=None):
        return ticker.upper(), "0000320193", "Apple Inc."

    async def fake_stmts(ticker: str, stmt_type: str, period_type: str, db=None):
        if stmt_type == "income_statement":
            return [
                _stmt("income_statement", 2025, "2025-09-27", {"revenue": 400.0, "net_income": 100.0}),
                _stmt("income_statement", 2024, "2024-09-28", {"revenue": 380.0, "net_income": 95.0}),
            ]
        if stmt_type == "balance_sheet":
            return [
                _stmt("balance_sheet", 2025, "2025-09-27", {"current_assets": 150.0, "current_liabilities": 100.0, "stockholders_equity": 60.0}),
                _stmt("balance_sheet", 2024, "2024-09-28", {"stockholders_equity": 50.0}),
            ]
        return [_stmt("cash_flow", 2025, "2025-09-27", {"operating_cash_flow": 120.0, "capital_expenditures": 10.0})]

    async def fake_quote(_ticker: str):
        return None, None

    monkeypatch.setattr(companies_routes.market_data_service.sec, "resolve_cik", fake_resolve)
    monkeypatch.setattr(companies_routes.market_data_service.sec, "get_financial_statements", fake_stmts)
    monkeypatch.setattr(companies_routes.market_data_service, "get_quote_with_notice", fake_quote)

    app = create_app()
    app.dependency_overrides[get_db] = fake_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/api/v1/companies/AAPL/metrics?period_type=annual")
        assert resp.status_code == 200
        data = resp.json()
        assert data["ticker"] == "AAPL"
        assert len(data["metrics"]) == 14
        fcf = next(m for m in data["metrics"] if m["metric_id"] == "free_cash_flow")
        assert fcf["status"] == "ok"
        assert fcf["value"] == pytest.approx(110.0)
