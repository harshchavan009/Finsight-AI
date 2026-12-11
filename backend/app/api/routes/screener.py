from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache_utils import TTL_FILINGS_SECONDS, single_flight
from app.core.security import sanitize_ticker
from app.db.session import get_db
from app.metrics.service import compute_company_metrics
from app.providers.base import ProviderError
from app.services.market_data import market_data_service

router = APIRouter(prefix="/screener", tags=["screener"])


class ScreenerRow(BaseModel):
    ticker: str
    name: str
    cik: str | None = None
    sic: str | None = None
    sic_description: str | None = None
    fiscal_period: str | None = None
    revenue_growth_yoy: float | None = None
    gross_margin: float | None = None
    operating_margin: float | None = None
    net_margin: float | None = None
    ebitda_margin: float | None = None
    current_ratio: float | None = None
    debt_to_equity: float | None = None
    roe_average_equity: float | None = None
    free_cash_flow: float | None = None
    pe_ratio: float | None = None
    ev_to_ebitda: float | None = None
    source: str = "sec_edgar_xbrl"
    as_of: datetime


class ScreenerResponse(BaseModel):
    as_of: datetime
    universe_count: int
    matched_count: int
    rows: list[ScreenerRow]
    errors: list[str] = []


async def _load_ticker_screener_row(
    sym: str, db: AsyncSession
) -> tuple[ScreenerRow | None, str | None]:
    async def _compute() -> dict:
        profile = await market_data_service.sec.get_company_profile(sym, db=db)
        inc = await market_data_service.sec.get_financial_statements(
            profile.ticker, "income_statement", "annual", db=db
        )
        bal = await market_data_service.sec.get_financial_statements(
            profile.ticker, "balance_sheet", "annual", db=db
        )
        cf = await market_data_service.sec.get_financial_statements(
            profile.ticker, "cash_flow", "annual", db=db
        )
        quote, _ = await market_data_service.get_quote_with_notice(profile.ticker)
        bundle = compute_company_metrics(
            ticker=profile.ticker,
            period_type="annual",
            income_statements=inc,
            balance_sheets=bal,
            cashflow_statements=cf,
            quote=quote,
        )
        metric_map = {
            m.metric_id: (round(m.value, 4) if m.value is not None and m.status == "ok" else None)
            for m in bundle.metrics
        }
        return ScreenerRow(
            ticker=profile.ticker,
            name=profile.name,
            cik=profile.cik,
            sic=profile.sic,
            sic_description=profile.sic_description,
            fiscal_period=bundle.fiscal_period,
            revenue_growth_yoy=metric_map.get("revenue_growth_yoy"),
            gross_margin=metric_map.get("gross_margin"),
            operating_margin=metric_map.get("operating_margin"),
            net_margin=metric_map.get("net_margin"),
            ebitda_margin=metric_map.get("ebitda_margin"),
            current_ratio=metric_map.get("current_ratio"),
            debt_to_equity=metric_map.get("debt_to_equity"),
            roe_average_equity=metric_map.get("roe_average_equity"),
            free_cash_flow=metric_map.get("free_cash_flow"),
            pe_ratio=metric_map.get("pe_ratio"),
            ev_to_ebitda=metric_map.get("ev_to_ebitda"),
            source="sec_edgar_xbrl",
            as_of=bundle.as_of,
        ).model_dump(mode="json")

    try:
        cached = await single_flight.get_or_fetch(
            f"screener:row:{sym}:v1", TTL_FILINGS_SECONDS, _compute
        )
        return ScreenerRow.model_validate(cached), None
    except ProviderError as exc:
        return None, f"{sym}: {exc.message}"


@router.get("", response_model=ScreenerResponse)
async def screen_equities(
    db: Annotated[AsyncSession, Depends(get_db)],
    tickers: str = Query(default="AAPL,MSFT,NVDA", max_length=320),
    sector_q: str | None = Query(default=None, max_length=80),
    min_rev_growth: float | None = Query(default=None),
    min_gross_margin: float | None = Query(default=None),
    min_op_margin: float | None = Query(default=None),
    min_net_margin: float | None = Query(default=None),
    max_debt_equity: float | None = Query(default=None),
    min_roe: float | None = Query(default=None),
) -> ScreenerResponse:
    symbols: list[str] = []
    for raw in tickers.split(","):
        cleaned = raw.strip()
        if not cleaned:
            continue
        sym = sanitize_ticker(cleaned)
        if sym not in symbols:
            symbols.append(sym)
        if len(symbols) >= 15:
            break

    if not symbols:
        symbols = ["AAPL", "MSFT", "NVDA"]

    all_rows: list[ScreenerRow] = []
    errors: list[str] = []
    for sym in symbols:
        row, err = await _load_ticker_screener_row(sym, db)
        if row is not None:
            all_rows.append(row)
        if err:
            errors.append(err)

    matched: list[ScreenerRow] = []
    sector_filter = sector_q.strip().lower() if sector_q and sector_q.strip() else None

    for r in all_rows:
        if sector_filter:
            hay = f"{r.sic or ''} {r.sic_description or ''} {r.name}".lower()
            if sector_filter not in hay:
                continue
        if min_rev_growth is not None and (
            r.revenue_growth_yoy is None or r.revenue_growth_yoy < min_rev_growth
        ):
            continue
        if min_gross_margin is not None and (
            r.gross_margin is None or r.gross_margin < min_gross_margin
        ):
            continue
        if min_op_margin is not None and (
            r.operating_margin is None or r.operating_margin < min_op_margin
        ):
            continue
        if min_net_margin is not None and (
            r.net_margin is None or r.net_margin < min_net_margin
        ):
            continue
        if max_debt_equity is not None and (
            r.debt_to_equity is None or r.debt_to_equity > max_debt_equity
        ):
            continue
        if min_roe is not None and (
            r.roe_average_equity is None or r.roe_average_equity < min_roe
        ):
            continue
        matched.append(r)

    return ScreenerResponse(
        as_of=datetime.now(UTC),
        universe_count=len(all_rows),
        matched_count=len(matched),
        rows=matched,
        errors=errors,
    )
