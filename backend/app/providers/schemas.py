from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

CapabilityState = Literal[
    "available",
    "unavailable",
    "rate_limited",
    "not_configured",
    "error",
]


class DataProvenance(BaseModel):
    source: str
    as_of: datetime
    is_delayed: bool | None = None
    feed_type: Literal["real_time", "delayed", "end_of_day", "filing", "computed"] = "filing"
    fiscal_period: str | None = None
    currency: str | None = None


class NormalizedQuote(BaseModel):
    ticker: str
    price: float
    change: float | None = None
    change_percent: float | None = None
    volume: int | None = None
    market_cap: float | None = None
    day_high: float | None = None
    day_low: float | None = None
    previous_close: float | None = None
    exchange: str | None = None
    market_status: str | None = None
    provenance: DataProvenance


class PriceBar(BaseModel):
    timestamp: datetime
    open: float
    high: float
    low: float
    close: float
    volume: int | None = None


class CompanyProfile(BaseModel):
    ticker: str
    name: str
    cik: str | None = None
    exchange: str | None = None
    sector: str | None = None
    industry: str | None = None
    sic: str | None = None
    sic_description: str | None = None
    website: str | None = None
    description: str | None = None
    fiscal_year_end: str | None = None
    currency: str = "USD"
    provenance: DataProvenance


class StatementLineItem(BaseModel):
    key: str
    label: str
    value: float | None = None
    currency: str = "USD"
    unit: str = "USD"
    concept: str | None = None
    filed_date: str | None = None
    accession_number: str | None = None


class FinancialStatement(BaseModel):
    ticker: str
    statement_type: Literal["income_statement", "balance_sheet", "cash_flow"]
    period_type: Literal["annual", "quarterly"]
    fiscal_year: int
    fiscal_period: str
    period_end: str
    filed_date: str | None = None
    accession_number: str | None = None
    is_amended: bool = False
    currency: str = "USD"
    items: list[StatementLineItem] = Field(default_factory=list)
    provenance: DataProvenance


class EarningsEvent(BaseModel):
    ticker: str
    fiscal_date_ending: str
    report_date: str | None = None
    fiscal_period: str | None = None
    eps_actual: float | None = None
    eps_estimate: float | None = None
    eps_surprise: float | None = None
    eps_surprise_percent: float | None = None
    revenue_actual: float | None = None
    revenue_estimate: float | None = None
    revenue_surprise: float | None = None
    revenue_surprise_percent: float | None = None
    provenance: DataProvenance


class FilingMetadata(BaseModel):
    ticker: str
    cik: str
    accession_number: str
    form: str
    filing_date: str
    report_date: str | None = None
    primary_document: str | None = None
    sec_url: str
    is_amended: bool = False
    provenance: DataProvenance


class TranscriptDocument(BaseModel):
    ticker: str
    fiscal_year: int | None = None
    fiscal_quarter: int | None = None
    report_date: str | None = None
    source_type: Literal["provider_transcript", "edgar_exhibit_99_1", "user_upload"]
    source_url: str | None = None
    content: str
    provenance: DataProvenance


class PeerMetricRow(BaseModel):
    ticker: str
    name: str | None = None
    market_cap: float | None = None
    price: float | None = None
    pe_ratio: float | None = None
    ev_to_ebitda: float | None = None
    gross_margin: float | None = None
    operating_margin: float | None = None
    revenue_growth_yoy: float | None = None
    debt_to_equity: float | None = None
    provenance: DataProvenance


class EndpointCapability(BaseModel):
    endpoint: str
    label: str
    status: CapabilityState
    http_status: int | None = None
    reason: str
    latency_ms: float | None = None
    checked_at: datetime


class ProviderStatus(BaseModel):
    provider_id: str
    name: str
    category: Literal["market_data", "filings", "llm"]
    configured: bool
    key_hint: str
    circuit_state: Literal["closed", "open", "half_open"]
    rate_limit_rule: str
    last_error: str | None = None
    capabilities: list[EndpointCapability] = Field(default_factory=list)
    checked_at: datetime


class InsiderTransaction(BaseModel):
    ticker: str
    owner_name: str
    owner_role: str
    transaction_date: str | None = None
    filing_date: str
    transaction_code: str
    transaction_label: str
    acquired_disposed: str | None = None
    shares: float | None = None
    price_per_share: float | None = None
    total_value: float | None = None
    shares_owned_after: float | None = None
    accession_number: str
    sec_url: str
    source: str = "sec_edgar_form4"


class InstitutionalHolderRecord(BaseModel):
    holder_name: str
    holder_cik: str
    form: str
    filing_date: str
    shares: float | None = None
    market_value_usd: float | None = None
    cusip: str | None = None
    sec_url: str
    source: str
