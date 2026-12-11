from datetime import UTC, datetime, time
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.providers.base import ProviderError
from app.providers.fred import EconomicReleaseEvent, MacroIndicatorPoint
from app.services.market_data import (
    MarketOverviewResponse,
    MarketStripResponse,
    ProviderNotice,
    market_data_service,
)

router = APIRouter(prefix="/market", tags=["market"])

ET_TZ = ZoneInfo("America/New_York")


class MarketStatusResponse(BaseModel):
    market: str
    session: str
    is_open: bool
    eastern_time: str
    as_of: datetime
    source: str


def compute_us_market_status(now_utc: datetime | None = None) -> MarketStatusResponse:
    now = now_utc or datetime.now(UTC)
    et_now = now.astimezone(ET_TZ)
    weekday = et_now.weekday()  # 0=Mon, 6=Sun
    t = et_now.time()

    if weekday >= 5:
        session = "CLOSED"
        is_open = False
    elif time(4, 0) <= t < time(9, 30):
        session = "PRE_MARKET"
        is_open = False
    elif time(9, 30) <= t < time(16, 0):
        session = "OPEN"
        is_open = True
    elif time(16, 0) <= t < time(20, 0):
        session = "AFTER_HOURS"
        is_open = False
    else:
        session = "CLOSED"
        is_open = False

    return MarketStatusResponse(
        market="US Equities (NYSE/NASDAQ)",
        session=session,
        is_open=is_open,
        eastern_time=et_now.strftime("%Y-%m-%d %H:%M:%S %Z"),
        as_of=now,
        source="system_clock_et",
    )


@router.get("/status", response_model=MarketStatusResponse)
async def get_market_status() -> MarketStatusResponse:
    return compute_us_market_status()


@router.get("/strip", response_model=MarketStripResponse)
async def get_market_strip(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> MarketStripResponse:
    return await market_data_service.get_market_strip(db)


@router.get("/overview", response_model=MarketOverviewResponse)
async def get_market_overview(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> MarketOverviewResponse:
    return await market_data_service.get_market_overview(db)


class EarningsCalendarEntry(BaseModel):
    ticker: str
    date: str
    fiscal_period: str | None = None
    eps_actual: float | None = None
    eps_estimate: float | None = None
    revenue_actual: float | None = None
    revenue_estimate: float | None = None
    source: str


class EarningsCalendarResponse(BaseModel):
    as_of: datetime
    events: list[EarningsCalendarEntry]
    fmp_notice: ProviderNotice | None = None


class EconomicCalendarResponse(BaseModel):
    as_of: datetime
    releases: list[EconomicReleaseEvent]
    macro_indicators: list[MacroIndicatorPoint]
    fred_notice: ProviderNotice | None = None


@router.get("/earnings-calendar", response_model=EarningsCalendarResponse)
async def get_earnings_calendar(
    db: Annotated[AsyncSession, Depends(get_db)],
    tickers: str = Query(default="AAPL,MSFT,NVDA", max_length=120),
) -> EarningsCalendarResponse:
    now = datetime.now(UTC)
    entries: list[EarningsCalendarEntry] = []
    fmp_notice: ProviderNotice | None = None

    if market_data_service.fmp.settings.has_fmp_key:
        try:
            cal = await market_data_service.fmp.get_earnings_calendar(limit=25)
            for row in cal:
                sym = str(row.get("symbol") or "").upper().strip()
                dt = str(row.get("date") or "").strip()
                if not sym or not dt:
                    continue
                entries.append(
                    EarningsCalendarEntry(
                        ticker=sym,
                        date=dt,
                        fiscal_period=str(row.get("fiscalDateEnding") or "") or None,
                        eps_actual=float(row["eps"]) if row.get("eps") is not None else None,
                        eps_estimate=float(row["epsEstimated"])
                        if row.get("epsEstimated") is not None
                        else None,
                        revenue_actual=float(row["revenue"])
                        if row.get("revenue") is not None
                        else None,
                        revenue_estimate=float(row["revenueEstimated"])
                        if row.get("revenueEstimated") is not None
                        else None,
                        source="fmp_earnings_calendar",
                    )
                )
        except ProviderError as exc:
            fmp_notice = ProviderNotice(
                provider=exc.provider, status="unavailable", message=exc.message
            )
    else:
        fmp_notice = ProviderNotice(
            provider="fmp",
            status="not_configured",
            message="FMP_API_KEY is not configured; consensus calendar & estimates are unavailable. Showing SEC EDGAR filing actuals for selected US tickers.",
        )

    if not entries:
        symbols = [s.strip().upper() for s in tickers.split(",") if s.strip()][:6] or ["AAPL", "MSFT", "NVDA"]
        for sym in symbols:
            try:
                evs, _ = await market_data_service.get_earnings_with_fallback(sym, db=db)
                for ev in evs[:4]:
                    entries.append(
                        EarningsCalendarEntry(
                            ticker=ev.ticker,
                            date=ev.report_date or ev.fiscal_date_ending,
                            fiscal_period=ev.fiscal_period,
                            eps_actual=ev.eps_actual,
                            eps_estimate=ev.eps_estimate,
                            revenue_actual=ev.revenue_actual,
                            revenue_estimate=ev.revenue_estimate,
                            source=ev.provenance.source,
                        )
                    )
            except ProviderError:
                continue
        entries.sort(key=lambda e: e.date, reverse=True)

    return EarningsCalendarResponse(
        as_of=now,
        events=entries,
        fmp_notice=fmp_notice,
    )


@router.get("/economic-calendar", response_model=EconomicCalendarResponse)
async def get_economic_calendar() -> EconomicCalendarResponse:
    now = datetime.now(UTC)
    if not market_data_service.fred.settings.has_fred_key:
        return EconomicCalendarResponse(
            as_of=now,
            releases=[],
            macro_indicators=[],
            fred_notice=ProviderNotice(
                provider="fred",
                status="not_configured",
                message="FRED_API_KEY is not configured; Federal Reserve Economic Data release schedule and macro indicators are unavailable.",
            ),
        )
    try:
        releases = await market_data_service.fred.get_release_calendar(limit=12)
        macro = await market_data_service.fred.get_macro_strip()
        return EconomicCalendarResponse(
            as_of=now,
            releases=releases,
            macro_indicators=macro,
            fred_notice=None,
        )
    except ProviderError as exc:
        return EconomicCalendarResponse(
            as_of=now,
            releases=[],
            macro_indicators=[],
            fred_notice=ProviderNotice(
                provider=exc.provider, status="unavailable", message=exc.message
            ),
        )
