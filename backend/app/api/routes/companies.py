from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import sanitize_plain_text, sanitize_ticker
from app.db.models import UploadedTranscript
from app.db.session import get_db
from app.metrics.schemas import CompanyMetricsBundle
from app.metrics.service import compute_company_metrics
from app.providers.base import (
    ProviderError,
    ProviderRateLimitError,
    TickerNotFoundError,
)
from app.providers.schemas import (
    EarningsEvent,
    FilingMetadata,
    FinancialStatement,
    InsiderTransaction,
    InstitutionalHolderRecord,
    PriceBar,
    TranscriptDocument,
)
from app.services.analysis import (
    EarningsIntelligenceResponse,
    PeersComparisonResponse,
    StatementsAnalysisResponse,
    TranscriptAnalysisResponse,
    UploadedTranscriptSummary,
    analyze_transcript_or_release,
    build_earnings_intelligence,
    build_peer_comparison,
    build_statements_analysis,
)
from app.services.market_data import CompanySnapshotResponse, ProviderNotice, market_data_service

router = APIRouter(prefix="/companies", tags=["companies"])


class FilingsListResponse(BaseModel):
    ticker: str
    source: str
    as_of: datetime
    filings: list[FilingMetadata]


class StatementsResponse(BaseModel):
    ticker: str
    statement_type: str
    period_type: str
    as_of: datetime
    statements: list[FinancialStatement]


def _raise_http_for_provider_error(exc: ProviderError) -> None:
    if isinstance(exc, TickerNotFoundError):
        raise HTTPException(status_code=404, detail={"provider": exc.provider, "message": exc.message})
    if isinstance(exc, ProviderRateLimitError):
        raise HTTPException(status_code=429, detail={"provider": exc.provider, "message": exc.message})
    raise HTTPException(
        status_code=exc.status_code or 503,
        detail={"provider": exc.provider, "message": exc.message},
    )


@router.get("/{ticker}/snapshot", response_model=CompanySnapshotResponse)
async def get_company_snapshot(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CompanySnapshotResponse:
    try:
        return await market_data_service.get_company_snapshot(ticker, db=db)
    except ProviderError as exc:
        _raise_http_for_provider_error(exc)


@router.get("/{ticker}/filings", response_model=FilingsListResponse)
async def get_company_filings(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    limit: int = Query(default=40, ge=1, le=100),
) -> FilingsListResponse:
    try:
        filings = await market_data_service.sec.get_filings(ticker, limit=limit, db=db)
        resolved = filings[0].ticker if filings else ticker.upper().strip()
        return FilingsListResponse(
            ticker=resolved,
            source="sec_edgar_submissions",
            as_of=datetime.now(UTC),
            filings=filings,
        )
    except ProviderError as exc:
        _raise_http_for_provider_error(exc)


@router.get("/{ticker}/statements", response_model=StatementsResponse)
async def get_company_statements(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    statement_type: Literal["income_statement", "balance_sheet", "cash_flow"] = "income_statement",
    period_type: Literal["annual", "quarterly"] = "annual",
) -> StatementsResponse:
    try:
        stmts = await market_data_service.get_statements(
            ticker, statement_type=statement_type, period_type=period_type, db=db
        )
        return StatementsResponse(
            ticker=ticker.upper().strip(),
            statement_type=statement_type,
            period_type=period_type,
            as_of=datetime.now(UTC),
            statements=stmts,
        )
    except ProviderError as exc:
        _raise_http_for_provider_error(exc)


@router.get("/{ticker}/metrics", response_model=CompanyMetricsBundle)
async def get_company_metrics(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    period_type: Literal["annual", "quarterly"] = "annual",
) -> CompanyMetricsBundle:
    try:
        resolved_ticker, _, _ = await market_data_service.sec.resolve_cik(ticker, db=db)
        income = await market_data_service.sec.get_financial_statements(
            resolved_ticker, "income_statement", period_type, db=db
        )
        balance = await market_data_service.sec.get_financial_statements(
            resolved_ticker, "balance_sheet", period_type, db=db
        )
        cashflow = await market_data_service.sec.get_financial_statements(
            resolved_ticker, "cash_flow", period_type, db=db
        )
        quote, _ = await market_data_service.get_quote_with_notice(resolved_ticker)
        return compute_company_metrics(
            ticker=resolved_ticker,
            period_type=period_type,
            income_statements=income,
            balance_sheets=balance,
            cashflow_statements=cashflow,
            quote=quote,
        )
    except ProviderError as exc:
        _raise_http_for_provider_error(exc)


class PricesResponse(BaseModel):
    ticker: str
    range: str
    source: str | None = None
    as_of: datetime
    bars: list[PriceBar]
    notice: ProviderNotice | None = None


class EarningsResponse(BaseModel):
    ticker: str
    as_of: datetime
    events: list[EarningsEvent]
    notice: ProviderNotice | None = None


@router.get("/{ticker}/prices", response_model=PricesResponse)
async def get_company_prices(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    range_key: Literal["1M", "3M", "6M", "1Y", "5Y"] = Query(default="1Y", alias="range"),
) -> PricesResponse:
    try:
        resolved_ticker, _, _ = await market_data_service.sec.resolve_cik(ticker, db=db)
        bars, notice, source = await market_data_service.get_historical_prices_with_notice(
            resolved_ticker, range_key=range_key
        )
        return PricesResponse(
            ticker=resolved_ticker,
            range=range_key,
            source=source,
            as_of=datetime.now(UTC),
            bars=bars,
            notice=notice,
        )
    except ProviderError as exc:
        _raise_http_for_provider_error(exc)


@router.get("/{ticker}/earnings", response_model=EarningsResponse)
async def get_company_earnings(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> EarningsResponse:
    try:
        resolved_ticker, _, _ = await market_data_service.sec.resolve_cik(ticker, db=db)
        events, notice = await market_data_service.get_earnings_with_fallback(
            resolved_ticker, db=db
        )
        return EarningsResponse(
            ticker=resolved_ticker,
            as_of=datetime.now(UTC),
            events=events,
            notice=notice,
        )
    except ProviderError as exc:
        _raise_http_for_provider_error(exc)


@router.get("/{ticker}/earnings-release", response_model=TranscriptDocument)
async def get_company_earnings_release(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    fiscal_year: int | None = None,
    fiscal_quarter: int | None = None,
) -> TranscriptDocument:
    try:
        return await market_data_service.get_earnings_release_or_transcript(
            ticker, fiscal_year=fiscal_year, fiscal_quarter=fiscal_quarter, db=db
        )
    except ProviderError as exc:
        _raise_http_for_provider_error(exc)


@router.get("/{ticker}/statements-analysis", response_model=StatementsAnalysisResponse)
async def get_statements_analysis(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    statement_type: Literal["income_statement", "balance_sheet", "cash_flow"] = "income_statement",
    period_type: Literal["annual", "quarterly"] = "annual",
) -> StatementsAnalysisResponse:
    try:
        return await build_statements_analysis(ticker, statement_type, period_type, db=db)
    except ProviderError as exc:
        _raise_http_for_provider_error(exc)


@router.get("/{ticker}/earnings-intelligence", response_model=EarningsIntelligenceResponse)
async def get_earnings_intelligence(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> EarningsIntelligenceResponse:
    try:
        return await build_earnings_intelligence(ticker, db=db)
    except ProviderError as exc:
        _raise_http_for_provider_error(exc)


@router.get("/{ticker}/transcript-analysis", response_model=TranscriptAnalysisResponse)
async def get_transcript_analysis(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    fiscal_year: int | None = None,
    fiscal_quarter: int | None = None,
    uploaded_id: int | None = None,
) -> TranscriptAnalysisResponse:
    try:
        return await analyze_transcript_or_release(
            ticker,
            db=db,
            fiscal_year=fiscal_year,
            fiscal_quarter=fiscal_quarter,
            uploaded_id=uploaded_id,
        )
    except ProviderError as exc:
        _raise_http_for_provider_error(exc)


class TranscriptUploadRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=200)
    fiscal_year: int | None = Field(default=None, ge=1990, le=2100)
    fiscal_quarter: int | None = Field(default=None, ge=1, le=4)
    report_date: str | None = Field(default=None, max_length=32)
    content: str = Field(..., min_length=50, max_length=2_000_000)


@router.post("/{ticker}/transcripts/upload", response_model=UploadedTranscriptSummary, status_code=201)
async def upload_transcript(
    ticker: str,
    payload: TranscriptUploadRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> UploadedTranscriptSummary:
    clean_ticker = sanitize_ticker(ticker)
    try:
        resolved, _, _ = await market_data_service.sec.resolve_cik(clean_ticker, db=db)
    except ProviderError as exc:
        _raise_http_for_provider_error(exc)

    rec = UploadedTranscript(
        ticker=resolved,
        title=sanitize_plain_text(payload.title),
        fiscal_year=payload.fiscal_year,
        fiscal_quarter=payload.fiscal_quarter,
        report_date=sanitize_plain_text(payload.report_date) if payload.report_date else None,
        content=sanitize_plain_text(payload.content),
    )
    db.add(rec)
    await db.commit()
    await db.refresh(rec)
    return UploadedTranscriptSummary(
        id=rec.id,
        ticker=rec.ticker,
        title=rec.title,
        fiscal_year=rec.fiscal_year,
        fiscal_quarter=rec.fiscal_quarter,
        report_date=rec.report_date,
        uploaded_at=rec.uploaded_at,
    )


@router.get("/{ticker}/peers", response_model=PeersComparisonResponse)
async def get_peers_comparison(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PeersComparisonResponse:
    try:
        return await build_peer_comparison(ticker, db=db)
    except ProviderError as exc:
        _raise_http_for_provider_error(exc)


class InsidersResponse(BaseModel):
    ticker: str
    as_of: datetime
    source: str
    transactions: list[InsiderTransaction]


class HoldersResponse(BaseModel):
    ticker: str
    as_of: datetime
    source: str
    holders: list[InstitutionalHolderRecord]


@router.get("/{ticker}/insiders", response_model=InsidersResponse)
async def get_company_insiders(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> InsidersResponse:
    try:
        txs = await market_data_service.sec.get_insider_transactions(ticker, limit=8, db=db)
    except ProviderError as exc:
        _raise_http_for_provider_error(exc)
    return InsidersResponse(
        ticker=ticker.upper().strip(),
        as_of=datetime.now(UTC),
        source="sec_edgar_form4",
        transactions=txs,
    )


@router.get("/{ticker}/holders", response_model=HoldersResponse)
async def get_company_holders(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> HoldersResponse:
    try:
        holders = await market_data_service.sec.get_institutional_holders(ticker, db=db)
    except ProviderError as exc:
        _raise_http_for_provider_error(exc)
    return HoldersResponse(
        ticker=ticker.upper().strip(),
        as_of=datetime.now(UTC),
        source="sec_edgar_13f_13g_13d",
        holders=holders,
    )
