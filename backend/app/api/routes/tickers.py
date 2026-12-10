from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.services.market_data import market_data_service

router = APIRouter(prefix="/tickers", tags=["tickers"])


class TickerSearchItem(BaseModel):
    ticker: str
    cik: str
    name: str
    exchange: str
    source: str


class TickerSearchResponse(BaseModel):
    query: str
    count: int
    as_of: datetime
    results: list[TickerSearchItem]
    notice: str | None = None


@router.get("/search", response_model=TickerSearchResponse)
async def search_tickers(
    db: Annotated[AsyncSession, Depends(get_db)],
    q: str = Query(..., min_length=1, max_length=32),
    limit: int = Query(default=12, ge=1, le=50),
) -> TickerSearchResponse:
    matches = await market_data_service.sec.search_tickers(q, db=db, limit=limit)
    notice = None
    if not matches:
        notice = (
            f"No US SEC-listed ticker matched '{q.strip().upper()}'. "
            "FinSight AI covers listed US equities filed with SEC EDGAR."
        )
    return TickerSearchResponse(
        query=q.strip().upper(),
        count=len(matches),
        as_of=datetime.now(UTC),
        results=[TickerSearchItem(**item) for item in matches],
        notice=notice,
    )
