from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import sanitize_plain_text, sanitize_ticker
from app.db.session import get_db
from app.providers.base import ProviderError, ProviderRateLimitError, TickerNotFoundError
from app.rag.qa_service import (
    AskRequest,
    AskResponse,
    FilingReaderResponse,
    IngestedDocumentSummary,
    IngestResponse,
    answer_company_question,
    get_filing_reader,
    ingest_company_filings,
    list_ingested_documents,
)

router = APIRouter(prefix="/companies", tags=["rag"])


def _handle_provider_err(exc: ProviderError) -> None:
    if isinstance(exc, TickerNotFoundError):
        raise HTTPException(status_code=404, detail={"provider": exc.provider, "message": exc.message})
    if isinstance(exc, ProviderRateLimitError):
        raise HTTPException(status_code=429, detail={"provider": exc.provider, "message": exc.message})
    raise HTTPException(
        status_code=exc.status_code or 503,
        detail={"provider": exc.provider, "message": exc.message},
    )


@router.get("/{ticker}/rag/documents", response_model=list[IngestedDocumentSummary])
async def get_rag_documents(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[IngestedDocumentSummary]:
    try:
        return await list_ingested_documents(ticker, db)
    except ProviderError as exc:
        _handle_provider_err(exc)


@router.post("/{ticker}/rag/ingest", response_model=IngestResponse)
async def trigger_rag_ingest(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    limit_filings: int = Query(default=3, ge=1, le=6),
    force: bool = Query(default=False),
) -> IngestResponse:
    try:
        return await ingest_company_filings(
            ticker, db, limit_filings=limit_filings, force=force
        )
    except ProviderError as exc:
        _handle_provider_err(exc)


@router.post("/{ticker}/rag/ask", response_model=AskResponse)
async def ask_rag(
    ticker: str,
    payload: AskRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AskResponse:
    clean_ticker = sanitize_ticker(ticker)
    clean_question = sanitize_plain_text(payload.question)
    try:
        return await answer_company_question(
            clean_ticker,
            clean_question,
            db,
            filing_type=payload.filing_type,
            accession_number=payload.accession_number,
        )
    except ProviderError as exc:
        _handle_provider_err(exc)


@router.get("/{ticker}/filings/{accession}/reader", response_model=FilingReaderResponse)
async def read_filing_sections(
    ticker: str,
    accession: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> FilingReaderResponse:
    clean_ticker = sanitize_ticker(ticker)
    try:
        return await get_filing_reader(clean_ticker, accession, db)
    except ProviderError as exc:
        _handle_provider_err(exc)
