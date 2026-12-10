from datetime import UTC, datetime, timedelta

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.providers.alpha_vantage import AlphaVantageProvider
from app.providers.base import ProviderError
from app.providers.fmp import FmpProvider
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


class MarketDataService:
    """Orchestrates SEC EDGAR, FMP, and Alpha Vantage with honest error attribution."""

    def __init__(self) -> None:
        self.sec = SecEdgarProvider(
            limiter=provider_registry.sec_limiter,
            breaker=provider_registry.breakers["sec_edgar"],
        )
        self.fmp = FmpProvider(breaker=provider_registry.breakers["fmp"])
        self.av = AlphaVantageProvider(breaker=provider_registry.breakers["alpha_vantage"])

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


market_data_service = MarketDataService()
