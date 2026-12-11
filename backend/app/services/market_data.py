import asyncio
from datetime import UTC, datetime, timedelta
from typing import Literal

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache_utils import TTL_MARKET_SERIES_SECONDS, single_flight
from app.metrics.service import compute_company_metrics
from app.providers.alpha_vantage import AlphaVantageProvider
from app.providers.base import ProviderError
from app.providers.fmp import FmpProvider
from app.providers.fred import FredProvider, MacroIndicatorPoint
from app.providers.registry import provider_registry
from app.providers.schemas import (
    CompanyProfile,
    DataProvenance,
    EarningsEvent,
    FilingMetadata,
    FinancialStatement,
    NormalizedQuote,
    PriceBar,
    TranscriptDocument,
)
from app.providers.sec_edgar import SecEdgarProvider


class ProviderNotice(BaseModel):
    provider: str
    status: str
    message: str


class CompanySnapshotResponse(BaseModel):
    ticker: str
    as_of: datetime
    profile: CompanyProfile
    quote: NormalizedQuote | None = None
    quote_notice: ProviderNotice | None = None
    latest_annual_income: FinancialStatement | None = None
    latest_annual_balance: FinancialStatement | None = None
    latest_annual_cashflow: FinancialStatement | None = None
    recent_filings: list[FilingMetadata] = []


class MarketStripItem(BaseModel):
    id: str
    symbol: str
    label: str
    kind: Literal["index", "sector", "fundamental_benchmark"]
    value: float | None = None
    unit: Literal["USD", "percent", "ratio", "multiple"] = "percent"
    delta_pct: float | None = None
    source: str
    feed_type: str
    is_delayed: bool | None = None
    as_of: datetime
    href: str


class MarketTerrainPoint(BaseModel):
    label: str
    code: str
    elevation: float
    raw_value: float
    unit: str
    source: str
    as_of: datetime


class MarketStripResponse(BaseModel):
    mode: Literal["market_prices", "sec_fundamental_benchmarks"]
    headline: str
    as_of: datetime
    items: list[MarketStripItem]
    terrain_series: list[MarketTerrainPoint]
    quote_notice: ProviderNotice | None = None


class MarketMoverItem(BaseModel):
    symbol: str
    name: str
    price: float | None = None
    change: float | None = None
    changes_percentage: float | None = None
    source: str
    is_delayed: bool | None = True
    as_of: datetime


class MarketNewsItem(BaseModel):
    id: str
    title: str
    summary: str | None = None
    ticker: str | None = None
    source: str
    url: str
    published_at: str


class MarketOverviewResponse(BaseModel):
    as_of: datetime
    indices: list[MarketStripItem]
    sectors: list[MarketStripItem]
    gainers: list[MarketMoverItem]
    losers: list[MarketMoverItem]
    macro_indicators: list[MacroIndicatorPoint]
    news: list[MarketNewsItem]
    fmp_notice: ProviderNotice | None = None
    fred_notice: ProviderNotice | None = None


class MarketDataService:
    """Orchestrates SEC EDGAR, FMP, and Alpha Vantage with honest error attribution."""

    def __init__(self) -> None:
        self.sec = SecEdgarProvider(
            limiter=provider_registry.sec_limiter,
            breaker=provider_registry.breakers["sec_edgar"],
        )
        self.fmp = FmpProvider(breaker=provider_registry.breakers["fmp"])
        self.av = AlphaVantageProvider(breaker=provider_registry.breakers["alpha_vantage"])
        self.fred = FredProvider(breaker=provider_registry.breakers["fred"])

    async def get_quote_with_notice(
        self, ticker: str
    ) -> tuple[NormalizedQuote | None, ProviderNotice | None]:
        # Try FMP first, then optional Alpha Vantage; never fabricate fallback prices
        errors: list[str] = []
        for provider in (self.fmp, self.av):
            try:
                quote = await provider.get_quote(ticker)
                return quote, None
            except ProviderError as exc:
                errors.append(f"{exc.provider}: {exc.message}")

        return None, ProviderNotice(
            provider="fmp / alpha_vantage",
            status="unavailable",
            message=" | ".join(errors),
        )

    async def get_historical_prices_with_notice(
        self, ticker: str, range_key: str = "1Y"
    ) -> tuple[list[PriceBar], ProviderNotice | None, str | None]:
        errors: list[str] = []
        bars: list[PriceBar] = []
        source: str | None = None

        for provider, src_name in ((self.fmp, "fmp_eod"), (self.av, "alpha_vantage_daily")):
            try:
                bars = await provider.get_historical_prices(ticker, range_key=range_key)
                source = src_name
                break
            except ProviderError as exc:
                errors.append(f"{exc.provider}: {exc.message}")

        if not bars:
            return (
                [],
                ProviderNotice(
                    provider="fmp / alpha_vantage",
                    status="unavailable",
                    message=" | ".join(errors) if errors else "No price bars returned by provider.",
                ),
                None,
            )

        days_map = {"1M": 31, "3M": 92, "6M": 183, "1Y": 366, "5Y": 1827}
        days = days_map.get(range_key.upper(), 366)
        cutoff = datetime.now(UTC) - timedelta(days=days)
        filtered = [b for b in bars if b.timestamp >= cutoff]
        return filtered or bars[-252:], None, source

    async def get_earnings_with_fallback(
        self, ticker: str, db: AsyncSession
    ) -> tuple[list[EarningsEvent], ProviderNotice | None]:
        try:
            events = await self.fmp.get_earnings(ticker)
            if events:
                return events, None
        except ProviderError as exc:
            fmp_msg = f"{exc.provider}: {exc.message}"
        else:
            fmp_msg = "FMP returned no earnings history for this ticker."

        # Fallback to SEC EDGAR filing dates (10-Q / 10-K / 8-K) without inventing estimates
        filings = await self.sec.get_filings(
            ticker, forms={"10-K", "10-Q", "8-K"}, limit=24, db=db
        )
        income_q = await self.sec.get_financial_statements(
            ticker, "income_statement", "quarterly", db=db
        )
        income_by_end = {s.period_end: s for s in income_q}
        now = datetime.now(UTC)

        fallback_events: list[EarningsEvent] = []
        for f in filings:
            if f.form not in ("10-Q", "10-K"):
                continue
            stmt = income_by_end.get(f.report_date or "")
            rev_val = (
                next((i.value for i in stmt.items if i.key == "revenue"), None) if stmt else None
            )
            eps_val = (
                next((i.value for i in stmt.items if i.key == "eps_diluted"), None) if stmt else None
            )
            fallback_events.append(
                EarningsEvent(
                    ticker=f.ticker,
                    fiscal_date_ending=f.report_date or f.filing_date,
                    report_date=f.filing_date,
                    fiscal_period=f"{stmt.fiscal_year} {stmt.fiscal_period}" if stmt else f.form,
                    eps_actual=eps_val,
                    eps_estimate=None,
                    revenue_actual=rev_val,
                    revenue_estimate=None,
                    provenance=DataProvenance(
                        source="sec_edgar_filings",
                        as_of=now,
                        is_delayed=False,
                        feed_type="filing",
                    ),
                )
            )

        notice = ProviderNotice(
            provider="fmp",
            status="fallback_sec_edgar",
            message=f"{fmp_msg} Showing SEC EDGAR filing actuals without consensus estimates.",
        )
        return fallback_events[:12], notice

    async def get_company_snapshot(
        self, ticker: str, db: AsyncSession
    ) -> CompanySnapshotResponse:
        # 1. Verify US SEC listing first (raises TickerNotFoundError 404 for e.g. RELIANCE)
        profile = await self.sec.get_company_profile(ticker, db=db)

        # 2. Fetch SEC filings & XBRL statements
        filings = await self.sec.get_filings(profile.ticker, limit=12, db=db)
        income = await self.sec.get_financial_statements(
            profile.ticker, "income_statement", "annual", db=db
        )
        balance = await self.sec.get_financial_statements(
            profile.ticker, "balance_sheet", "annual", db=db
        )
        cashflow = await self.sec.get_financial_statements(
            profile.ticker, "cash_flow", "annual", db=db
        )

        # 3. Fetch live/delayed market quote if configured & allowed
        quote, quote_notice = await self.get_quote_with_notice(profile.ticker)

        return CompanySnapshotResponse(
            ticker=profile.ticker,
            as_of=datetime.now(UTC),
            profile=profile,
            quote=quote,
            quote_notice=quote_notice,
            latest_annual_income=income[0] if income else None,
            latest_annual_balance=balance[0] if balance else None,
            latest_annual_cashflow=cashflow[0] if cashflow else None,
            recent_filings=filings,
        )

    async def get_statements(
        self,
        ticker: str,
        statement_type: str,
        period_type: str,
        db: AsyncSession,
    ) -> list[FinancialStatement]:
        # Primary source: SEC EDGAR XBRL companyfacts
        statements = await self.sec.get_financial_statements(
            ticker, statement_type, period_type, db=db
        )
        if statements:
            return statements
        # Fallback to FMP only if configured
        return await self.fmp.get_financial_statements(ticker, statement_type, period_type)

    async def get_earnings_release_or_transcript(
        self,
        ticker: str,
        fiscal_year: int | None,
        fiscal_quarter: int | None,
        db: AsyncSession,
    ) -> TranscriptDocument:
        try:
            return await self.fmp.get_transcript(ticker, fiscal_year, fiscal_quarter)
        except ProviderError:
            return await self.sec.get_transcript(ticker, fiscal_year, fiscal_quarter, db=db)

    async def get_market_strip(self, db: AsyncSession) -> MarketStripResponse:
        async def _build() -> dict:
            now = datetime.now(UTC)
            fmp_error: str | None = None

            if self.fmp.settings.has_fmp_key:
                try:
                    sectors = await self.fmp.get_sector_performance()
                    index_quotes = await asyncio.gather(
                        *(self.fmp.get_quote(sym) for sym in ("SPY", "QQQ", "DIA")),
                        return_exceptions=True,
                    )
                    items: list[MarketStripItem] = []
                    terrain: list[MarketTerrainPoint] = []

                    for q in index_quotes:
                        if isinstance(q, NormalizedQuote):
                            items.append(
                                MarketStripItem(
                                    id=f"idx-{q.ticker}",
                                    symbol=q.ticker,
                                    label=f"{q.ticker} ETF",
                                    kind="index",
                                    value=q.price,
                                    unit="USD",
                                    delta_pct=q.change_percent,
                                    source=q.provenance.source,
                                    feed_type=q.provenance.feed_type,
                                    is_delayed=q.provenance.is_delayed,
                                    as_of=q.provenance.as_of,
                                    href="/markets",
                                )
                            )

                    for sec_row in sectors[:11]:
                        name = str(sec_row.get("sector") or "").strip()
                        raw_pct = str(sec_row.get("changesPercentage") or "0").replace("%", "").strip()
                        try:
                            pct = float(raw_pct)
                        except ValueError:
                            continue
                        if not name:
                            continue
                        code = "".join(w[0] for w in name.split()[:3]).upper()
                        items.append(
                            MarketStripItem(
                                id=f"sec-{code}",
                                symbol=code,
                                label=name,
                                kind="sector",
                                value=pct,
                                unit="percent",
                                delta_pct=pct,
                                source="fmp_sector_performance",
                                feed_type="delayed",
                                is_delayed=True,
                                as_of=now,
                                href="/markets",
                            )
                        )
                        terrain.append(
                            MarketTerrainPoint(
                                label=name,
                                code=code,
                                elevation=max(-1.5, min(1.5, pct / 2.5)),
                                raw_value=pct,
                                unit="percent",
                                source="fmp_sector_performance",
                                as_of=now,
                            )
                        )

                    if items and terrain:
                        return MarketStripResponse(
                            mode="market_prices",
                            headline="Live US Index & Sector Performance",
                            as_of=now,
                            items=items,
                            terrain_series=terrain,
                            quote_notice=None,
                        ).model_dump(mode="json")
                except ProviderError as exc:
                    fmp_error = f"{exc.provider}: {exc.message}"
            else:
                fmp_error = "FMP_API_KEY is not configured; live market index and sector price feeds are unavailable."

            # Honest real-data mode when FMP is unconfigured/unavailable:
            # Compute deterministic Python XBRL metrics over live SEC EDGAR filings for US benchmarks
            benchmark_tickers = ("AAPL", "MSFT", "NVDA")

            items_sec: list[MarketStripItem] = []
            terrain_sec: list[MarketTerrainPoint] = []
            metric_focus = [
                ("revenue_growth_yoy", "Rev Growth"),
                ("gross_margin", "Gross Margin"),
                ("operating_margin", "Op Margin"),
            ]

            for sym in benchmark_tickers:
                try:
                    inc = await self.sec.get_financial_statements(
                        sym, "income_statement", "annual", db=db
                    )
                    bal = await self.sec.get_financial_statements(
                        sym, "balance_sheet", "annual", db=db
                    )
                    cf = await self.sec.get_financial_statements(
                        sym, "cash_flow", "annual", db=db
                    )
                except ProviderError as exc:
                    fmp_error = (f"{fmp_error} | {sym}: {exc.message}") if fmp_error else exc.message
                    continue

                bundle = compute_company_metrics(
                    ticker=sym,
                    period_type="annual",
                    income_statements=inc,
                    balance_sheets=bal,
                    cashflow_statements=cf,
                    quote=None,
                )
                for m_id, short_label in metric_focus:
                    metric = next((m for m in bundle.metrics if m.metric_id == m_id), None)
                    if metric and metric.value is not None and metric.status == "ok":
                        items_sec.append(
                            MarketStripItem(
                                id=f"sec-{sym}-{m_id}",
                                symbol=sym,
                                label=f"{sym} {short_label} ({bundle.fiscal_period or 'FY'})",
                                kind="fundamental_benchmark",
                                value=round(metric.value, 2),
                                unit="percent",
                                delta_pct=round(metric.value, 2),
                                source="sec_edgar_xbrl",
                                feed_type="filing_fundamental",
                                is_delayed=None,
                                as_of=bundle.as_of,
                                href=f"/company/{sym}",
                            )
                        )
                        terrain_sec.append(
                            MarketTerrainPoint(
                                label=f"{sym} {short_label}",
                                code=f"{sym}:{m_id[:3].upper()}",
                                elevation=round(max(-1.0, min(1.5, metric.value / 50.0)), 4),
                                raw_value=round(metric.value, 2),
                                unit="percent",
                                source="sec_edgar_xbrl",
                                as_of=bundle.as_of,
                            )
                        )

            return MarketStripResponse(
                mode="sec_fundamental_benchmarks",
                headline="SEC EDGAR XBRL Benchmark Terrain (Live Filings)",
                as_of=now,
                items=items_sec,
                terrain_series=terrain_sec,
                quote_notice=ProviderNotice(
                    provider="fmp",
                    status="not_configured" if not self.fmp.settings.has_fmp_key else "unavailable",
                    message=fmp_error or "FMP market feed unavailable.",
                ),
            ).model_dump(mode="json")

        payload = await single_flight.get_or_fetch(
            "market:strip:v2", TTL_MARKET_SERIES_SECONDS, _build
        )
        return MarketStripResponse.model_validate(payload)

    async def get_market_overview(self, db: AsyncSession) -> MarketOverviewResponse:
        async def _build() -> dict:
            now = datetime.now(UTC)
            indices: list[MarketStripItem] = []
            sectors: list[MarketStripItem] = []
            gainers: list[MarketMoverItem] = []
            losers: list[MarketMoverItem] = []
            macro_indicators: list[MacroIndicatorPoint] = []
            news: list[MarketNewsItem] = []
            fmp_notice: ProviderNotice | None = None
            fred_notice: ProviderNotice | None = None

            # 1. FMP indices, sectors, movers, and stock news (honest error if key missing/unavailable)
            if self.fmp.settings.has_fmp_key:
                try:
                    sector_rows, movers_raw, stock_news = await asyncio.gather(
                        self.fmp.get_sector_performance(),
                        self.fmp.get_market_movers(),
                        self.fmp.get_stock_news(limit=8),
                    )
                    idx_quotes = await asyncio.gather(
                        *(self.fmp.get_quote(sym) for sym in ("SPY", "QQQ", "DIA", "IWM")),
                        return_exceptions=True,
                    )
                    for q in idx_quotes:
                        if isinstance(q, NormalizedQuote):
                            indices.append(
                                MarketStripItem(
                                    id=f"idx-{q.ticker}",
                                    symbol=q.ticker,
                                    label=f"{q.ticker} ETF",
                                    kind="index",
                                    value=q.price,
                                    unit="USD",
                                    delta_pct=q.change_percent,
                                    source=q.provenance.source,
                                    feed_type=q.provenance.feed_type,
                                    is_delayed=q.provenance.is_delayed,
                                    as_of=q.provenance.as_of,
                                    href=f"/company/{q.ticker}",
                                )
                            )
                    for sec_row in sector_rows[:11]:
                        name = str(sec_row.get("sector") or "").strip()
                        raw_pct = str(sec_row.get("changesPercentage") or "0").replace("%", "").strip()
                        try:
                            pct = float(raw_pct)
                        except ValueError:
                            continue
                        if not name:
                            continue
                        code = "".join(w[0] for w in name.split()[:3]).upper()
                        sectors.append(
                            MarketStripItem(
                                id=f"sec-{code}",
                                symbol=code,
                                label=name,
                                kind="sector",
                                value=pct,
                                unit="percent",
                                delta_pct=pct,
                                source="fmp_sector_performance",
                                feed_type="delayed",
                                is_delayed=True,
                                as_of=now,
                                href="/screener",
                            )
                        )
                    for m in movers_raw.get("gainers", []):
                        sym = str(m.get("symbol") or "").upper().strip()
                        if not sym:
                            continue
                        gainers.append(
                            MarketMoverItem(
                                symbol=sym,
                                name=str(m.get("name") or sym),
                                price=float(m["price"]) if m.get("price") is not None else None,
                                change=float(m["change"]) if m.get("change") is not None else None,
                                changes_percentage=float(m["changesPercentage"])
                                if m.get("changesPercentage") is not None
                                else None,
                                source="fmp_movers",
                                is_delayed=True,
                                as_of=now,
                            )
                        )
                    for m in movers_raw.get("losers", []):
                        sym = str(m.get("symbol") or "").upper().strip()
                        if not sym:
                            continue
                        losers.append(
                            MarketMoverItem(
                                symbol=sym,
                                name=str(m.get("name") or sym),
                                price=float(m["price"]) if m.get("price") is not None else None,
                                change=float(m["change"]) if m.get("change") is not None else None,
                                changes_percentage=float(m["changesPercentage"])
                                if m.get("changesPercentage") is not None
                                else None,
                                source="fmp_movers",
                                is_delayed=True,
                                as_of=now,
                            )
                        )
                    for idx_n, art in enumerate(stock_news):
                        title = str(art.get("title") or "").strip()
                        url = str(art.get("url") or "").strip()
                        if not title or not url:
                            continue
                        news.append(
                            MarketNewsItem(
                                id=f"fmp-news-{idx_n}",
                                title=title,
                                summary=str(art.get("text") or "")[:240] or None,
                                ticker=str(art.get("symbol") or "").upper().strip() or None,
                                source=str(art.get("site") or "fmp_news"),
                                url=url,
                                published_at=str(art.get("publishedDate") or now.isoformat()),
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
                    message="FMP_API_KEY is not configured; live index quotes, sector heatmap, movers, and FMP news are unavailable.",
                )

            # 2. FRED macro strip
            if self.fred.settings.has_fred_key:
                try:
                    macro_indicators = await self.fred.get_macro_strip()
                except ProviderError as exc:
                    fred_notice = ProviderNotice(
                        provider=exc.provider, status="unavailable", message=exc.message
                    )
            else:
                fred_notice = ProviderNotice(
                    provider="fred",
                    status="not_configured",
                    message="FRED_API_KEY is not configured; macroeconomic indicators require a Federal Reserve FRED API key.",
                )

            # 3. Real SEC EDGAR 8-K Material Filings News Feed (always active, zero paid keys)
            for sym in ("AAPL", "MSFT", "NVDA"):
                try:
                    filings = await self.sec.get_filings(sym, limit=8, db=db)
                    for f in filings:
                        if f.form in ("8-K", "8-K/A", "10-Q", "10-K"):
                            news.append(
                                MarketNewsItem(
                                    id=f"sec-{sym}-{f.accession_number}",
                                    title=f"{sym} filed Form {f.form} with US SEC EDGAR ({f.accession_number})",
                                    summary=f"Official regulatory filing dated {f.filing_date}.",
                                    ticker=sym,
                                    source="sec_edgar_filings",
                                    url=f.sec_url,
                                    published_at=f.filing_date,
                                )
                            )
                except ProviderError:
                    continue

            news.sort(key=lambda item: item.published_at, reverse=True)
            return MarketOverviewResponse(
                as_of=now,
                indices=indices,
                sectors=sectors,
                gainers=gainers,
                losers=losers,
                macro_indicators=macro_indicators,
                news=news[:16],
                fmp_notice=fmp_notice,
                fred_notice=fred_notice,
            ).model_dump(mode="json")

        payload = await single_flight.get_or_fetch(
            "market:overview:v1", TTL_MARKET_SERIES_SECONDS, _build
        )
        return MarketOverviewResponse.model_validate(payload)


market_data_service = MarketDataService()
