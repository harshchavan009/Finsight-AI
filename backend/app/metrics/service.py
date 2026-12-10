from datetime import UTC, datetime
from typing import Literal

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
from app.metrics.schemas import CompanyMetricsBundle, MetricInputRef
from app.providers.schemas import FinancialStatement, NormalizedQuote


def _item_ref(stmt: FinancialStatement | None, key: str) -> MetricInputRef:
    if stmt is None:
        return MetricInputRef(name=key, value=None, source="missing_statement")
    item = next((i for i in stmt.items if i.key == key), None)
    if item is None:
        return MetricInputRef(
            name=key,
            value=None,
            unit=stmt.currency,
            source=stmt.provenance.source,
            period_end=stmt.period_end,
        )
    return MetricInputRef(
        name=key,
        value=item.value,
        unit=item.currency if item.unit != "shares" else "shares",
        source=stmt.provenance.source,
        concept=item.concept,
        accession_number=item.accession_number or stmt.accession_number,
        filed_date=item.filed_date or stmt.filed_date,
        period_end=stmt.period_end,
    )


def compute_company_metrics(
    *,
    ticker: str,
    period_type: Literal["annual", "quarterly"],
    income_statements: list[FinancialStatement],
    balance_sheets: list[FinancialStatement],
    cashflow_statements: list[FinancialStatement],
    quote: NormalizedQuote | None = None,
) -> CompanyMetricsBundle:
    curr_inc = income_statements[0] if income_statements else None
    prev_inc = income_statements[1] if len(income_statements) > 1 else None
    curr_bal = balance_sheets[0] if balance_sheets else None
    prev_bal = balance_sheets[1] if len(balance_sheets) > 1 else None
    curr_cf = cashflow_statements[0] if cashflow_statements else None

    fiscal_period = (
        f"FY{curr_inc.fiscal_year} {curr_inc.fiscal_period}"
        if curr_inc
        else (f"FY{curr_bal.fiscal_year} {curr_bal.fiscal_period}" if curr_bal else None)
    )
    period_end = curr_inc.period_end if curr_inc else (curr_bal.period_end if curr_bal else None)

    # D&A can come from Income Statement or Cash Flow Statement
    da_ref = _item_ref(curr_inc, "depreciation_amortization")
    if da_ref.value is None:
        da_ref = _item_ref(curr_cf, "depreciation_amortization")

    # Total debt helper from balance sheet (short_term_debt + long_term_debt)
    st_debt = _item_ref(curr_bal, "short_term_debt")
    lt_debt = _item_ref(curr_bal, "long_term_debt")
    total_debt_ref = MetricInputRef(
        name="total_debt",
        value=((st_debt.value or 0.0) + (lt_debt.value or 0.0))
        if (st_debt.value is not None or lt_debt.value is not None)
        else None,
        unit=lt_debt.unit or st_debt.unit,
        source=f"computed({st_debt.source}, {lt_debt.source})",
        period_end=curr_bal.period_end if curr_bal else None,
    )

    price_ref = MetricInputRef(
        name="share_price",
        value=quote.price if quote else None,
        unit=quote.provenance.currency if quote else "USD",
        source=quote.provenance.source if quote else "quote_unavailable",
        period_end=quote.provenance.as_of.date().isoformat() if quote else None,
    )
    mc_val = quote.market_cap if quote else None
    if mc_val is None and quote is not None:
        shares_ref = _item_ref(curr_bal, "shares_outstanding")
        if shares_ref.value is None:
            shares_ref = _item_ref(curr_inc, "diluted_shares")
        if shares_ref.value is not None:
            mc_val = quote.price * shares_ref.value
    mc_ref = MetricInputRef(
        name="market_cap",
        value=mc_val,
        unit=quote.provenance.currency if quote else "USD",
        source=quote.provenance.source if quote else "quote_unavailable",
        period_end=quote.provenance.as_of.date().isoformat() if quote else None,
    )

    growth_label = "YoY" if period_type == "annual" else "QoQ"

    metrics = [
        calc_revenue_growth(
            _item_ref(curr_inc, "revenue"),
            _item_ref(prev_inc, "revenue"),
            period_label=growth_label,
            fiscal_period=fiscal_period,
        ),
        calc_gross_margin(
            _item_ref(curr_inc, "gross_profit"),
            _item_ref(curr_inc, "revenue"),
            _item_ref(curr_inc, "cost_of_revenue"),
            fiscal_period=fiscal_period,
        ),
        calc_operating_margin(
            _item_ref(curr_inc, "operating_income"),
            _item_ref(curr_inc, "revenue"),
            fiscal_period=fiscal_period,
        ),
        calc_net_margin(
            _item_ref(curr_inc, "net_income"),
            _item_ref(curr_inc, "revenue"),
            fiscal_period=fiscal_period,
        ),
        calc_ebitda_margin(
            _item_ref(curr_inc, "operating_income"),
            da_ref,
            _item_ref(curr_inc, "revenue"),
            fiscal_period=fiscal_period,
        ),
        calc_current_ratio(
            _item_ref(curr_bal, "current_assets"),
            _item_ref(curr_bal, "current_liabilities"),
            fiscal_period=fiscal_period,
        ),
        calc_debt_to_equity(
            total_debt_ref,
            _item_ref(curr_bal, "stockholders_equity"),
            st_debt,
            lt_debt,
            fiscal_period=fiscal_period,
        ),
        calc_roe_average_equity(
            _item_ref(curr_inc, "net_income"),
            _item_ref(prev_bal, "stockholders_equity"),
            _item_ref(curr_bal, "stockholders_equity"),
            fiscal_period=fiscal_period,
        ),
        calc_free_cash_flow(
            _item_ref(curr_cf, "operating_cash_flow"),
            _item_ref(curr_cf, "capital_expenditures"),
            fiscal_period=fiscal_period,
        ),
        calc_working_capital(
            _item_ref(curr_bal, "current_assets"),
            _item_ref(curr_bal, "current_liabilities"),
            fiscal_period=fiscal_period,
        ),
        calc_interest_coverage(
            _item_ref(curr_inc, "operating_income"),
            _item_ref(curr_inc, "interest_expense"),
            fiscal_period=fiscal_period,
        ),
        calc_diluted_eps_growth(
            _item_ref(curr_inc, "eps_diluted"),
            _item_ref(prev_inc, "eps_diluted"),
            period_label=growth_label,
            fiscal_period=fiscal_period,
        ),
        calc_pe_ratio(
            price_ref,
            _item_ref(curr_inc, "eps_diluted"),
            fiscal_period=fiscal_period,
        ),
        calc_ev_to_ebitda(
            mc_ref,
            total_debt_ref,
            _item_ref(curr_bal, "cash_and_equivalents"),
            _item_ref(curr_inc, "operating_income"),
            da_ref,
            short_term_investments=_item_ref(curr_bal, "short_term_investments"),
            fiscal_period=fiscal_period,
        ),
    ]

    return CompanyMetricsBundle(
        ticker=ticker.upper().strip(),
        period_type=period_type,
        period_end=period_end,
        fiscal_period=fiscal_period,
        as_of=datetime.now(UTC),
        metrics=metrics,
    )
