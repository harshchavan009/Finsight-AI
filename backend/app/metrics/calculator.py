from datetime import UTC, datetime
from typing import Literal

from app.metrics.schemas import MetricInputRef, MetricResult


def _make_ref(
    name: str,
    value: float | None,
    source: str = "input",
    unit: str = "USD",
    concept: str | None = None,
    accession_number: str | None = None,
    filed_date: str | None = None,
    period_end: str | None = None,
) -> MetricInputRef:
    return MetricInputRef(
        name=name,
        value=value,
        unit=unit,
        source=source,
        concept=concept,
        accession_number=accession_number,
        filed_date=filed_date,
        period_end=period_end,
    )


def ensure_ref(ref: MetricInputRef | float | None, name: str, source: str = "direct") -> MetricInputRef:
    if isinstance(ref, MetricInputRef):
        return ref
    return _make_ref(name=name, value=float(ref) if ref is not None else None, source=source)


def _check_currency_consistency(refs: list[MetricInputRef]) -> str | None:
    units = {
        r.unit
        for r in refs
        if r.value is not None and r.unit and r.unit not in ("shares", "pure", "USD/shares")
    }
    if "MIXED" in units or len(units) > 1:
        return f"Mixed or inconsistent currencies across inputs: {sorted(units)}"
    return None


def _build_result(
    *,
    metric_id: str,
    label: str,
    value: float | None,
    unit: Literal["ratio", "percent", "USD", "multiple"],
    formula: str,
    inputs: dict[str, MetricInputRef],
    status: Literal["ok", "undefined", "insufficient_data"],
    reason: str | None = None,
    fiscal_period: str | None = None,
) -> MetricResult:
    return MetricResult(
        metric_id=metric_id,
        label=label,
        value=round(value, 6) if value is not None else None,
        unit=unit,
        formula=formula,
        inputs=inputs,
        status=status,
        reason=reason,
        as_of=datetime.now(UTC),
        fiscal_period=fiscal_period,
    )


def _safe_ratio_metric(
    *,
    metric_id: str,
    label: str,
    numerator: MetricInputRef,
    denominator: MetricInputRef,
    unit: Literal["ratio", "percent", "USD", "multiple"],
    formula: str,
    scale: float = 1.0,
    zero_reason: str = "Denominator is zero",
    require_positive_denom: bool = False,
    negative_denom_reason: str = "Denominator is negative",
    fiscal_period: str | None = None,
    extra_inputs: dict[str, MetricInputRef] | None = None,
) -> MetricResult:
    inputs = {"numerator": numerator, "denominator": denominator, **(extra_inputs or {})}
    if numerator.value is None or denominator.value is None:
        missing = [k for k, v in inputs.items() if v.value is None]
        return _build_result(
            metric_id=metric_id,
            label=label,
            value=None,
            unit=unit,
            formula=formula,
            inputs=inputs,
            status="insufficient_data",
            reason=f"Missing required input(s): {', '.join(missing)}",
            fiscal_period=fiscal_period,
        )

    curr_err = _check_currency_consistency([numerator, denominator])
    if curr_err:
        return _build_result(
            metric_id=metric_id,
            label=label,
            value=None,
            unit=unit,
            formula=formula,
            inputs=inputs,
            status="insufficient_data",
            reason=curr_err,
            fiscal_period=fiscal_period,
        )

    if denominator.value == 0:
        return _build_result(
            metric_id=metric_id,
            label=label,
            value=None,
            unit=unit,
            formula=formula,
            inputs=inputs,
            status="undefined",
            reason=zero_reason,
            fiscal_period=fiscal_period,
        )
    if require_positive_denom and denominator.value < 0:
        return _build_result(
            metric_id=metric_id,
            label=label,
            value=None,
            unit=unit,
            formula=formula,
            inputs=inputs,
            status="undefined",
            reason=negative_denom_reason,
            fiscal_period=fiscal_period,
        )

    val = (numerator.value / denominator.value) * scale
    return _build_result(
        metric_id=metric_id,
        label=label,
        value=val,
        unit=unit,
        formula=formula,
        inputs=inputs,
        status="ok",
        fiscal_period=fiscal_period,
    )


def calc_revenue_growth(
    current_revenue: MetricInputRef | float | None,
    prior_revenue: MetricInputRef | float | None,
    *,
    period_label: str = "YoY",
    fiscal_period: str | None = None,
) -> MetricResult:
    curr = ensure_ref(current_revenue, "current_revenue")
    prev = ensure_ref(prior_revenue, "prior_revenue")
    formula = "(current_revenue - prior_revenue) / abs(prior_revenue)"
    inputs = {"current_revenue": curr, "prior_revenue": prev}
    metric_id = f"revenue_growth_{period_label.lower()}"
    label = f"Revenue Growth ({period_label})"

    if curr.value is None or prev.value is None:
        return _build_result(
            metric_id=metric_id,
            label=label,
            value=None,
            unit="percent",
            formula=formula,
            inputs=inputs,
            status="insufficient_data",
            reason="Current or prior period revenue is missing",
            fiscal_period=fiscal_period,
        )
    curr_err = _check_currency_consistency([curr, prev])
    if curr_err:
        return _build_result(
            metric_id=metric_id,
            label=label,
            value=None,
            unit="percent",
            formula=formula,
            inputs=inputs,
            status="insufficient_data",
            reason=curr_err,
            fiscal_period=fiscal_period,
        )
    if prev.value == 0:
        return _build_result(
            metric_id=metric_id,
            label=label,
            value=None,
            unit="percent",
            formula=formula,
            inputs=inputs,
            status="undefined",
            reason="Prior-period revenue is zero",
            fiscal_period=fiscal_period,
        )

    val = ((curr.value - prev.value) / abs(prev.value)) * 100.0
    return _build_result(
        metric_id=metric_id,
        label=label,
        value=val,
        unit="percent",
        formula=formula,
        inputs=inputs,
        status="ok",
        fiscal_period=fiscal_period,
    )


def calc_gross_margin(
    gross_profit: MetricInputRef | float | None,
    revenue: MetricInputRef | float | None,
    cost_of_revenue: MetricInputRef | float | None = None,
    *,
    fiscal_period: str | None = None,
) -> MetricResult:
    gp = ensure_ref(gross_profit, "gross_profit")
    rev = ensure_ref(revenue, "revenue")
    cor = ensure_ref(cost_of_revenue, "cost_of_revenue")
    extra: dict[str, MetricInputRef] = {}
    formula = "(gross_profit / revenue) * 100"

    if gp.value is None and rev.value is not None and cor.value is not None:
        curr_err = _check_currency_consistency([rev, cor])
        if curr_err:
            return _build_result(
                metric_id="gross_margin",
                label="Gross Margin",
                value=None,
                unit="percent",
                formula="((revenue - cost_of_revenue) / revenue) * 100",
                inputs={"revenue": rev, "cost_of_revenue": cor},
                status="insufficient_data",
                reason=curr_err,
                fiscal_period=fiscal_period,
            )
        gp = MetricInputRef(
            name="gross_profit_derived",
            value=rev.value - cor.value,
            unit=rev.unit,
            source=f"derived({rev.source} - {cor.source})",
            period_end=rev.period_end,
        )
        extra["cost_of_revenue"] = cor
        formula = "((revenue - cost_of_revenue) / revenue) * 100"

    return _safe_ratio_metric(
        metric_id="gross_margin",
        label="Gross Margin",
        numerator=gp,
        denominator=rev,
        unit="percent",
        formula=formula,
        scale=100.0,
        zero_reason="Revenue is zero; gross margin is undefined",
        fiscal_period=fiscal_period,
        extra_inputs=extra,
    )


def calc_operating_margin(
    operating_income: MetricInputRef | float | None,
    revenue: MetricInputRef | float | None,
    *,
    fiscal_period: str | None = None,
) -> MetricResult:
    return _safe_ratio_metric(
        metric_id="operating_margin",
        label="Operating Margin",
        numerator=ensure_ref(operating_income, "operating_income"),
        denominator=ensure_ref(revenue, "revenue"),
        unit="percent",
        formula="(operating_income / revenue) * 100",
        scale=100.0,
        zero_reason="Revenue is zero; operating margin is undefined",
        fiscal_period=fiscal_period,
    )


def calc_net_margin(
    net_income: MetricInputRef | float | None,
    revenue: MetricInputRef | float | None,
    *,
    fiscal_period: str | None = None,
) -> MetricResult:
    return _safe_ratio_metric(
        metric_id="net_margin",
        label="Net Margin",
        numerator=ensure_ref(net_income, "net_income"),
        denominator=ensure_ref(revenue, "revenue"),
        unit="percent",
        formula="(net_income / revenue) * 100",
        scale=100.0,
        zero_reason="Revenue is zero; net margin is undefined",
        fiscal_period=fiscal_period,
    )


def calc_ebitda_margin(
    operating_income: MetricInputRef | float | None,
    depreciation_amortization: MetricInputRef | float | None,
    revenue: MetricInputRef | float | None,
    ebitda: MetricInputRef | float | None = None,
    *,
    fiscal_period: str | None = None,
) -> MetricResult:
    op = ensure_ref(operating_income, "operating_income")
    da = ensure_ref(depreciation_amortization, "depreciation_amortization")
    rev = ensure_ref(revenue, "revenue")
    ebitda_ref = ensure_ref(ebitda, "ebitda")
    extra: dict[str, MetricInputRef] = {}
    formula = "(ebitda / revenue) * 100"

    if ebitda_ref.value is None:
        formula = "((operating_income + depreciation_amortization) / revenue) * 100"
        extra = {"operating_income": op, "depreciation_amortization": da}
        if op.value is not None and da.value is not None:
            curr_err = _check_currency_consistency([op, da])
            if curr_err:
                return _build_result(
                    metric_id="ebitda_margin",
                    label="EBITDA Margin",
                    value=None,
                    unit="percent",
                    formula=formula,
                    inputs={"revenue": rev, **extra},
                    status="insufficient_data",
                    reason=curr_err,
                    fiscal_period=fiscal_period,
                )
            ebitda_ref = MetricInputRef(
                name="ebitda_computed",
                value=op.value + da.value,
                unit=op.unit,
                source=f"computed({op.source} + {da.source})",
                period_end=op.period_end,
            )

    return _safe_ratio_metric(
        metric_id="ebitda_margin",
        label="EBITDA Margin",
        numerator=ebitda_ref,
        denominator=rev,
        unit="percent",
        formula=formula,
        scale=100.0,
        zero_reason="Revenue is zero; EBITDA margin is undefined",
        fiscal_period=fiscal_period,
        extra_inputs=extra,
    )


def calc_current_ratio(
    current_assets: MetricInputRef | float | None,
    current_liabilities: MetricInputRef | float | None,
    *,
    fiscal_period: str | None = None,
) -> MetricResult:
    return _safe_ratio_metric(
        metric_id="current_ratio",
        label="Current Ratio",
        numerator=ensure_ref(current_assets, "current_assets"),
        denominator=ensure_ref(current_liabilities, "current_liabilities"),
        unit="ratio",
        formula="current_assets / current_liabilities",
        zero_reason="Current liabilities are zero; current ratio is undefined",
        require_positive_denom=True,
        negative_denom_reason="Current liabilities are negative",
        fiscal_period=fiscal_period,
    )


def calc_debt_to_equity(
    total_debt: MetricInputRef | float | None,
    stockholders_equity: MetricInputRef | float | None,
    short_term_debt: MetricInputRef | float | None = None,
    long_term_debt: MetricInputRef | float | None = None,
    *,
    fiscal_period: str | None = None,
) -> MetricResult:
    debt = ensure_ref(total_debt, "total_debt")
    st = ensure_ref(short_term_debt, "short_term_debt")
    lt = ensure_ref(long_term_debt, "long_term_debt")
    eq = ensure_ref(stockholders_equity, "stockholders_equity")
    extra: dict[str, MetricInputRef] = {}
    formula = "total_debt / stockholders_equity"

    if debt.value is None and (st.value is not None or lt.value is not None):
        curr_err = _check_currency_consistency([st, lt])
        if curr_err:
            return _build_result(
                metric_id="debt_to_equity",
                label="Debt to Equity",
                value=None,
                unit="ratio",
                formula="(short_term_debt + long_term_debt) / stockholders_equity",
                inputs={"short_term_debt": st, "long_term_debt": lt, "stockholders_equity": eq},
                status="insufficient_data",
                reason=curr_err,
                fiscal_period=fiscal_period,
            )
        debt_sum = (st.value or 0.0) + (lt.value or 0.0)
        debt = MetricInputRef(
            name="total_debt_computed",
            value=debt_sum,
            unit=(lt.unit or st.unit),
            source=f"computed({st.source}, {lt.source})",
            period_end=eq.period_end,
        )
        extra = {"short_term_debt": st, "long_term_debt": lt}
        formula = "(short_term_debt + long_term_debt) / stockholders_equity"

    return _safe_ratio_metric(
        metric_id="debt_to_equity",
        label="Debt to Equity",
        numerator=debt,
        denominator=eq,
        unit="ratio",
        formula=formula,
        zero_reason="Stockholders' equity is zero; debt to equity is undefined",
        require_positive_denom=True,
        negative_denom_reason="Stockholders' equity is negative; debt to equity is undefined",
        fiscal_period=fiscal_period,
        extra_inputs=extra,
    )


def calc_roe_average_equity(
    net_income: MetricInputRef | float | None,
    beginning_equity: MetricInputRef | float | None,
    ending_equity: MetricInputRef | float | None,
    *,
    fiscal_period: str | None = None,
) -> MetricResult:
    ni = ensure_ref(net_income, "net_income")
    beg = ensure_ref(beginning_equity, "beginning_equity")
    end = ensure_ref(ending_equity, "ending_equity")
    formula = "(net_income / ((beginning_equity + ending_equity) / 2)) * 100"
    inputs = {"net_income": ni, "beginning_equity": beg, "ending_equity": end}

    if ni.value is None or beg.value is None or end.value is None:
        return _build_result(
            metric_id="roe",
            label="Return on Average Equity (ROE)",
            value=None,
            unit="percent",
            formula=formula,
            inputs=inputs,
            status="insufficient_data",
            reason="Net income, beginning equity, or ending equity is missing",
            fiscal_period=fiscal_period,
        )

    curr_err = _check_currency_consistency([ni, beg, end])
    if curr_err:
        return _build_result(
            metric_id="roe",
            label="Return on Average Equity (ROE)",
            value=None,
            unit="percent",
            formula=formula,
            inputs=inputs,
            status="insufficient_data",
            reason=curr_err,
            fiscal_period=fiscal_period,
        )

    avg_eq = (beg.value + end.value) / 2.0
    if avg_eq <= 0:
        return _build_result(
            metric_id="roe",
            label="Return on Average Equity (ROE)",
            value=None,
            unit="percent",
            formula=formula,
            inputs=inputs,
            status="undefined",
            reason="Average stockholders' equity is zero or negative; ROE is undefined",
            fiscal_period=fiscal_period,
        )

    return _build_result(
        metric_id="roe",
        label="Return on Average Equity (ROE)",
        value=(ni.value / avg_eq) * 100.0,
        unit="percent",
        formula=formula,
        inputs=inputs,
        status="ok",
        fiscal_period=fiscal_period,
    )


def calc_free_cash_flow(
    operating_cash_flow: MetricInputRef | float | None,
    capital_expenditures: MetricInputRef | float | None,
    *,
    fiscal_period: str | None = None,
) -> MetricResult:
    ocf = ensure_ref(operating_cash_flow, "operating_cash_flow")
    capex = ensure_ref(capital_expenditures, "capital_expenditures")
    formula = "operating_cash_flow - abs(capital_expenditures)"
    inputs = {"operating_cash_flow": ocf, "capital_expenditures": capex}

    if ocf.value is None or capex.value is None:
        return _build_result(
            metric_id="free_cash_flow",
            label="Free Cash Flow",
            value=None,
            unit="USD",
            formula=formula,
            inputs=inputs,
            status="insufficient_data",
            reason="Operating cash flow or capital expenditures is missing",
            fiscal_period=fiscal_period,
        )

    curr_err = _check_currency_consistency([ocf, capex])
    if curr_err:
        return _build_result(
            metric_id="free_cash_flow",
            label="Free Cash Flow",
            value=None,
            unit="USD",
            formula=formula,
            inputs=inputs,
            status="insufficient_data",
            reason=curr_err,
            fiscal_period=fiscal_period,
        )

    return _build_result(
        metric_id="free_cash_flow",
        label="Free Cash Flow",
        value=ocf.value - abs(capex.value),
        unit="USD",
        formula=formula,
        inputs=inputs,
        status="ok",
        fiscal_period=fiscal_period,
    )


def calc_working_capital(
    current_assets: MetricInputRef | float | None,
    current_liabilities: MetricInputRef | float | None,
    *,
    fiscal_period: str | None = None,
) -> MetricResult:
    ca = ensure_ref(current_assets, "current_assets")
    cl = ensure_ref(current_liabilities, "current_liabilities")
    formula = "current_assets - current_liabilities"
    inputs = {"current_assets": ca, "current_liabilities": cl}

    if ca.value is None or cl.value is None:
        return _build_result(
            metric_id="working_capital",
            label="Working Capital",
            value=None,
            unit="USD",
            formula=formula,
            inputs=inputs,
            status="insufficient_data",
            reason="Current assets or current liabilities is missing",
            fiscal_period=fiscal_period,
        )

    curr_err = _check_currency_consistency([ca, cl])
    if curr_err:
        return _build_result(
            metric_id="working_capital",
            label="Working Capital",
            value=None,
            unit="USD",
            formula=formula,
            inputs=inputs,
            status="insufficient_data",
            reason=curr_err,
            fiscal_period=fiscal_period,
        )

    return _build_result(
        metric_id="working_capital",
        label="Working Capital",
        value=ca.value - cl.value,
        unit="USD",
        formula=formula,
        inputs=inputs,
        status="ok",
        fiscal_period=fiscal_period,
    )


def calc_interest_coverage(
    operating_income: MetricInputRef | float | None,
    interest_expense: MetricInputRef | float | None,
    *,
    fiscal_period: str | None = None,
) -> MetricResult:
    op = ensure_ref(operating_income, "operating_income")
    ie = ensure_ref(interest_expense, "interest_expense")
    formula = "operating_income / abs(interest_expense)"
    inputs = {"operating_income": op, "interest_expense": ie}

    if op.value is None or ie.value is None:
        return _build_result(
            metric_id="interest_coverage",
            label="Interest Coverage",
            value=None,
            unit="multiple",
            formula=formula,
            inputs=inputs,
            status="insufficient_data",
            reason="Operating income or interest expense is missing",
            fiscal_period=fiscal_period,
        )

    curr_err = _check_currency_consistency([op, ie])
    if curr_err:
        return _build_result(
            metric_id="interest_coverage",
            label="Interest Coverage",
            value=None,
            unit="multiple",
            formula=formula,
            inputs=inputs,
            status="insufficient_data",
            reason=curr_err,
            fiscal_period=fiscal_period,
        )

    if ie.value == 0:
        return _build_result(
            metric_id="interest_coverage",
            label="Interest Coverage",
            value=None,
            unit="multiple",
            formula=formula,
            inputs=inputs,
            status="undefined",
            reason="Interest expense is zero; coverage multiple is undefined",
            fiscal_period=fiscal_period,
        )

    return _build_result(
        metric_id="interest_coverage",
        label="Interest Coverage",
        value=op.value / abs(ie.value),
        unit="multiple",
        formula=formula,
        inputs=inputs,
        status="ok",
        fiscal_period=fiscal_period,
    )


def calc_diluted_eps_growth(
    current_eps: MetricInputRef | float | None,
    prior_eps: MetricInputRef | float | None,
    *,
    period_label: str = "YoY",
    fiscal_period: str | None = None,
) -> MetricResult:
    curr = ensure_ref(current_eps, "current_diluted_eps")
    prev = ensure_ref(prior_eps, "prior_diluted_eps")
    formula = "((current_diluted_eps - prior_diluted_eps) / prior_diluted_eps) * 100"
    inputs = {"current_diluted_eps": curr, "prior_diluted_eps": prev}
    label = f"Diluted EPS Growth ({period_label})"

    if curr.value is None or prev.value is None:
        return _build_result(
            metric_id="diluted_eps_growth",
            label=label,
            value=None,
            unit="percent",
            formula=formula,
            inputs=inputs,
            status="insufficient_data",
            reason="Current or prior period diluted EPS is missing",
            fiscal_period=fiscal_period,
        )

    if prev.value <= 0:
        return _build_result(
            metric_id="diluted_eps_growth",
            label=label,
            value=None,
            unit="percent",
            formula=formula,
            inputs=inputs,
            status="undefined",
            reason="Prior-period diluted EPS is zero or negative; percentage growth is undefined",
            fiscal_period=fiscal_period,
        )

    return _build_result(
        metric_id="diluted_eps_growth",
        label=label,
        value=((curr.value - prev.value) / prev.value) * 100.0,
        unit="percent",
        formula=formula,
        inputs=inputs,
        status="ok",
        fiscal_period=fiscal_period,
    )


def calc_pe_ratio(
    price: MetricInputRef | float | None,
    diluted_eps: MetricInputRef | float | None,
    *,
    fiscal_period: str | None = None,
) -> MetricResult:
    return _safe_ratio_metric(
        metric_id="pe_ratio",
        label="Price / Earnings (P/E)",
        numerator=ensure_ref(price, "share_price"),
        denominator=ensure_ref(diluted_eps, "diluted_eps"),
        unit="multiple",
        formula="share_price / diluted_eps",
        zero_reason="Diluted EPS is zero; P/E is undefined",
        require_positive_denom=True,
        negative_denom_reason="Diluted EPS is negative; P/E is undefined for negative earnings",
        fiscal_period=fiscal_period,
    )


def calc_ev_to_ebitda(
    market_cap: MetricInputRef | float | None,
    total_debt: MetricInputRef | float | None,
    cash_and_equivalents: MetricInputRef | float | None,
    operating_income: MetricInputRef | float | None,
    depreciation_amortization: MetricInputRef | float | None,
    *,
    short_term_investments: MetricInputRef | float | None = None,
    ebitda: MetricInputRef | float | None = None,
    fiscal_period: str | None = None,
) -> MetricResult:
    mc = ensure_ref(market_cap, "market_cap")
    debt = ensure_ref(total_debt, "total_debt")
    cash = ensure_ref(cash_and_equivalents, "cash_and_equivalents")
    sti = ensure_ref(short_term_investments, "short_term_investments")
    op = ensure_ref(operating_income, "operating_income")
    da = ensure_ref(depreciation_amortization, "depreciation_amortization")
    ebitda_ref = ensure_ref(ebitda, "ebitda")

    formula = "(market_cap + total_debt - cash_and_investments) / ebitda"
    inputs = {
        "market_cap": mc,
        "total_debt": debt,
        "cash_and_equivalents": cash,
        "short_term_investments": sti,
        "operating_income": op,
        "depreciation_amortization": da,
    }

    if ebitda_ref.value is None and op.value is not None and da.value is not None:
        ebitda_ref = MetricInputRef(
            name="ebitda_computed",
            value=op.value + da.value,
            unit=op.unit,
            source=f"computed({op.source} + {da.source})",
            period_end=op.period_end,
        )

    if mc.value is None or debt.value is None or cash.value is None or ebitda_ref.value is None:
        missing = [
            k
            for k, v in {
                "market_cap": mc,
                "total_debt": debt,
                "cash_and_equivalents": cash,
                "ebitda": ebitda_ref,
            }.items()
            if v.value is None
        ]
        return _build_result(
            metric_id="ev_to_ebitda",
            label="EV / EBITDA",
            value=None,
            unit="multiple",
            formula=formula,
            inputs=inputs,
            status="insufficient_data",
            reason=f"Missing reliable input(s): {', '.join(missing)}",
            fiscal_period=fiscal_period,
        )

    curr_err = _check_currency_consistency([mc, debt, cash, ebitda_ref])
    if curr_err:
        return _build_result(
            metric_id="ev_to_ebitda",
            label="EV / EBITDA",
            value=None,
            unit="multiple",
            formula=formula,
            inputs=inputs,
            status="insufficient_data",
            reason=curr_err,
            fiscal_period=fiscal_period,
        )

    if ebitda_ref.value <= 0:
        return _build_result(
            metric_id="ev_to_ebitda",
            label="EV / EBITDA",
            value=None,
            unit="multiple",
            formula=formula,
            inputs=inputs,
            status="undefined",
            reason="EBITDA is zero or negative; EV/EBITDA multiple is undefined",
            fiscal_period=fiscal_period,
        )

    total_cash = cash.value + (sti.value or 0.0)
    ev = mc.value + debt.value - total_cash
    return _build_result(
        metric_id="ev_to_ebitda",
        label="EV / EBITDA",
        value=ev / ebitda_ref.value,
        unit="multiple",
        formula=formula,
        inputs=inputs,
        status="ok",
        fiscal_period=fiscal_period,
    )
