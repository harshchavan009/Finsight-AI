from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import sanitize_ticker
from app.db.models import CompanyTicker, WatchlistItem
from app.db.session import get_db
from app.providers.base import ProviderError, TickerNotFoundError
from app.providers.schemas import NormalizedQuote
from app.services.market_data import ProviderNotice, market_data_service

router = APIRouter(prefix="/watchlist", tags=["watchlist"])


class WatchlistAddRequest(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=16)


class WatchlistEntryResponse(BaseModel):
    ticker: str
    name: str | None = None
    cik: str | None = None
    added_at: datetime
    quote: NormalizedQuote | None = None
    quote_notice: ProviderNotice | None = None


class WatchlistListResponse(BaseModel):
    as_of: datetime
    items: list[WatchlistEntryResponse]


@router.get("", response_model=WatchlistListResponse)
async def get_watchlist(db: Annotated[AsyncSession, Depends(get_db)]) -> WatchlistListResponse:
    rows = (
        await db.execute(
            select(WatchlistItem, CompanyTicker)
            .outerjoin(CompanyTicker, WatchlistItem.ticker == CompanyTicker.ticker)
            .order_by(WatchlistItem.added_at.asc())
        )
    ).all()

    items: list[WatchlistEntryResponse] = []
    for wl, comp in rows:
        quote, notice = await market_data_service.get_quote_with_notice(wl.ticker)
        items.append(
            WatchlistEntryResponse(
                ticker=wl.ticker,
                name=comp.name if comp else None,
                cik=comp.cik if comp else None,
                added_at=wl.added_at,
                quote=quote,
                quote_notice=notice,
            )
        )

    return WatchlistListResponse(as_of=datetime.now(UTC), items=items)


@router.post("", response_model=WatchlistEntryResponse, status_code=201)
async def add_watchlist_item(
    payload: WatchlistAddRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> WatchlistEntryResponse:
    clean_ticker = sanitize_ticker(payload.ticker)
    try:
        resolved_ticker, cik10, name = await market_data_service.sec.resolve_cik(
            clean_ticker, db=db
        )
    except TickerNotFoundError as exc:
        raise HTTPException(
            status_code=404, detail={"provider": exc.provider, "message": exc.message}
        ) from exc
    except ProviderError as exc:
        raise HTTPException(
            status_code=503, detail={"provider": exc.provider, "message": exc.message}
        ) from exc

    stmt = pg_insert(WatchlistItem).values(ticker=resolved_ticker).on_conflict_do_nothing()
    await db.execute(stmt)
    await db.commit()

    row = (
        await db.execute(select(WatchlistItem).where(WatchlistItem.ticker == resolved_ticker))
    ).scalar_one()
    quote, notice = await market_data_service.get_quote_with_notice(resolved_ticker)
    return WatchlistEntryResponse(
        ticker=resolved_ticker,
        name=name,
        cik=cik10,
        added_at=row.added_at,
        quote=quote,
        quote_notice=notice,
    )


@router.delete("/{ticker}", status_code=204)
async def remove_watchlist_item(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    cleaned = ticker.upper().strip()
    await db.execute(delete(WatchlistItem).where(WatchlistItem.ticker == cleaned))
    await db.commit()
