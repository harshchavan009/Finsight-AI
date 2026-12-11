from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_user_optional, sanitize_plain_text, sanitize_ticker
from app.db.models import CompanyTicker, User, WatchlistItem
from app.db.session import get_db
from app.providers.base import ProviderError, TickerNotFoundError
from app.providers.schemas import NormalizedQuote
from app.services.market_data import ProviderNotice, market_data_service
from app.services.quote_poller import quote_poller

router = APIRouter(prefix="/watchlist", tags=["watchlist"])


class WatchlistAddRequest(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=16)
    note: str | None = Field(default=None, max_length=500)


class WatchlistNoteUpdate(BaseModel):
    note: str | None = Field(default=None, max_length=500)


class WatchlistEntryResponse(BaseModel):
    ticker: str
    name: str | None = None
    cik: str | None = None
    note: str | None = None
    added_at: datetime
    quote: NormalizedQuote | None = None
    quote_notice: ProviderNotice | None = None


class WatchlistListResponse(BaseModel):
    as_of: datetime
    scoped_user_email: str | None = None
    items: list[WatchlistEntryResponse]


def _user_scope_filter(user: User | None):
    return (
        WatchlistItem.user_id == user.id
        if user is not None
        else WatchlistItem.user_id.is_(None)
    )


@router.get("", response_model=WatchlistListResponse)
async def get_watchlist(
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User | None, Depends(get_current_user_optional)] = None,
) -> WatchlistListResponse:
    rows = (
        await db.execute(
            select(WatchlistItem, CompanyTicker)
            .outerjoin(CompanyTicker, WatchlistItem.ticker == CompanyTicker.ticker)
            .where(_user_scope_filter(user))
            .order_by(WatchlistItem.added_at.asc())
        )
    ).all()

    items: list[WatchlistEntryResponse] = []
    for wl, comp in rows:
        quote, notice = await quote_poller.get_latest_quote_frame(wl.ticker)
        items.append(
            WatchlistEntryResponse(
                ticker=wl.ticker,
                name=comp.name if comp else None,
                cik=comp.cik if comp else None,
                note=wl.note,
                added_at=wl.added_at,
                quote=quote,
                quote_notice=notice,
            )
        )

    return WatchlistListResponse(
        as_of=datetime.now(UTC),
        scoped_user_email=user.email if user else None,
        items=items,
    )


@router.post("", response_model=WatchlistEntryResponse, status_code=201)
async def add_watchlist_item(
    payload: WatchlistAddRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User | None, Depends(get_current_user_optional)] = None,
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

    clean_note = sanitize_plain_text(payload.note) if payload.note else None
    user_id = user.id if user is not None else None
    existing = (
        await db.execute(
            select(WatchlistItem).where(
                WatchlistItem.ticker == resolved_ticker, _user_scope_filter(user)
            )
        )
    ).scalar_one_or_none()

    if existing is None:
        if user_id is not None:
            stmt = (
                pg_insert(WatchlistItem)
                .values(ticker=resolved_ticker, user_id=user_id, note=clean_note)
                .on_conflict_do_nothing()
            )
            await db.execute(stmt)
        else:
            db.add(WatchlistItem(ticker=resolved_ticker, user_id=None, note=clean_note))
        await db.commit()
    elif clean_note is not None:
        existing.note = clean_note
        await db.commit()

    row = (
        await db.execute(
            select(WatchlistItem).where(
                WatchlistItem.ticker == resolved_ticker, _user_scope_filter(user)
            )
        )
    ).scalar_one()
    quote, notice = await quote_poller.get_latest_quote_frame(resolved_ticker)
    return WatchlistEntryResponse(
        ticker=resolved_ticker,
        name=name,
        cik=cik10,
        note=row.note,
        added_at=row.added_at,
        quote=quote,
        quote_notice=notice,
    )


@router.patch("/{ticker}/note", response_model=WatchlistEntryResponse)
async def update_watchlist_note(
    ticker: str,
    payload: WatchlistNoteUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User | None, Depends(get_current_user_optional)] = None,
) -> WatchlistEntryResponse:
    cleaned = sanitize_ticker(ticker)
    row = (
        await db.execute(
            select(WatchlistItem).where(
                WatchlistItem.ticker == cleaned, _user_scope_filter(user)
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail=f"Ticker '{cleaned}' is not on watchlist")

    row.note = sanitize_plain_text(payload.note) if payload.note else None
    await db.commit()
    await db.refresh(row)

    comp = (
        await db.execute(select(CompanyTicker).where(CompanyTicker.ticker == cleaned))
    ).scalar_one_or_none()
    quote, notice = await quote_poller.get_latest_quote_frame(cleaned)
    return WatchlistEntryResponse(
        ticker=row.ticker,
        name=comp.name if comp else None,
        cik=comp.cik if comp else None,
        note=row.note,
        added_at=row.added_at,
        quote=quote,
        quote_notice=notice,
    )


@router.delete("/{ticker}", status_code=204)
async def remove_watchlist_item(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User | None, Depends(get_current_user_optional)] = None,
) -> None:
    cleaned = ticker.upper().strip()
    await db.execute(
        delete(WatchlistItem).where(
            WatchlistItem.ticker == cleaned, _user_scope_filter(user)
        )
    )
    await db.commit()
