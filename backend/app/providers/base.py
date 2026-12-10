from abc import ABC, abstractmethod

from app.providers.schemas import (
    CompanyProfile,
    EarningsEvent,
    EndpointCapability,
    FilingMetadata,
    FinancialStatement,
    NormalizedQuote,
    PeerMetricRow,
    PriceBar,
    TranscriptDocument,
)


class ProviderError(Exception):
    """Base error for provider failures with explicit attribution."""

    def __init__(self, provider: str, message: str, status_code: int | None = None) -> None:
        self.provider = provider
        self.message = message
        self.status_code = status_code
        super().__init__(f"[{provider}] {message}")


class ProviderNotConfiguredError(ProviderError):
    pass


class ProviderUnavailableError(ProviderError):
    pass


class ProviderRateLimitError(ProviderError):
    pass


class TickerNotFoundError(ProviderError):
    pass


class MarketDataProvider(ABC):
    provider_id: str
    display_name: str

    @abstractmethod
    async def probe_capabilities(self) -> list[EndpointCapability]:
        """Probe endpoints allowed by the current configuration/plan."""

    async def get_quote(self, ticker: str) -> NormalizedQuote:
        raise ProviderUnavailableError(self.provider_id, "Quotes not supported by this provider")

    async def get_historical_prices(
        self, ticker: str, range_key: str = "1Y"
    ) -> list[PriceBar]:
        raise ProviderUnavailableError(
            self.provider_id, "Historical prices not supported by this provider"
        )

    async def get_company_profile(self, ticker: str) -> CompanyProfile:
        raise ProviderUnavailableError(
            self.provider_id, "Company profile not supported by this provider"
        )

    async def get_financial_statements(
        self,
        ticker: str,
        statement_type: str,
        period_type: str = "annual",
    ) -> list[FinancialStatement]:
        raise ProviderUnavailableError(
            self.provider_id, "Financial statements not supported by this provider"
        )

    async def get_earnings(self, ticker: str) -> list[EarningsEvent]:
        raise ProviderUnavailableError(
            self.provider_id, "Earnings calendar/estimates not supported by this provider"
        )

    async def get_filings(self, ticker: str) -> list[FilingMetadata]:
        raise ProviderUnavailableError(self.provider_id, "Filings not supported by this provider")

    async def get_peers(self, ticker: str) -> list[PeerMetricRow]:
        raise ProviderUnavailableError(self.provider_id, "Peers not supported by this provider")

    async def get_transcript(
        self, ticker: str, fiscal_year: int | None = None, fiscal_quarter: int | None = None
    ) -> TranscriptDocument:
        raise ProviderUnavailableError(
            self.provider_id, "Transcripts not supported by this provider"
        )
