from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.routes.auth import UserDTO, _to_dto
from app.core.security import get_current_user, sanitize_plain_text, sanitize_ticker
from app.db.models import AnalystNote, SavedScreen, User
from app.db.session import get_db

router = APIRouter(prefix="/account", tags=["account"])


class AccountPreferencesUpdate(BaseModel):
    email_alerts_enabled: bool | None = None
    in_app_alerts_enabled: bool | None = None


class SavedScreenCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    filters: dict = Field(default_factory=dict)
    tickers: list[str] = Field(default_factory=list)


class SavedScreenDTO(BaseModel):
    id: int
    name: str
    filters: dict
    tickers: list[str]
    created_at: datetime


class AnalystNoteCreate(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=16)
    title: str = Field(..., min_length=1, max_length=160)
    content: str = Field(..., min_length=1, max_length=8000)


class AnalystNoteDTO(BaseModel):
    id: int
    ticker: str
    title: str
    content: str
    created_at: datetime
    updated_at: datetime


@router.get("/screens", response_model=list[SavedScreenDTO])
async def list_saved_screens(
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[SavedScreenDTO]:
    rows = (
        await db.execute(
            select(SavedScreen)
            .where(SavedScreen.user_id == user.id)
            .order_by(SavedScreen.created_at.desc())
        )
    ).scalars().all()
    return [
        SavedScreenDTO(
            id=r.id,
            name=r.name,
            filters=r.filters_json or {},
            tickers=r.tickers_json or [],
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.post("/screens", response_model=SavedScreenDTO, status_code=201)
async def create_saved_screen(
    payload: SavedScreenCreate,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> SavedScreenDTO:
    screen = SavedScreen(
        user_id=user.id,
        name=sanitize_plain_text(payload.name),
        filters_json=payload.filters,
        tickers_json=[sanitize_ticker(t) for t in payload.tickers[:25]],
    )
    db.add(screen)
    await db.commit()
    await db.refresh(screen)
    return SavedScreenDTO(
        id=screen.id,
        name=screen.name,
        filters=screen.filters_json or {},
        tickers=screen.tickers_json or [],
        created_at=screen.created_at,
    )


@router.delete("/screens/{screen_id}", status_code=204)
async def delete_saved_screen(
    screen_id: int,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    await db.execute(
        delete(SavedScreen).where(
            SavedScreen.id == screen_id, SavedScreen.user_id == user.id
        )
    )
    await db.commit()


@router.get("/notes", response_model=list[AnalystNoteDTO])
async def list_notes(
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    ticker: str | None = Query(default=None, max_length=16),
) -> list[AnalystNoteDTO]:
    stmt = select(AnalystNote).where(AnalystNote.user_id == user.id)
    if ticker:
        stmt = stmt.where(AnalystNote.ticker == sanitize_ticker(ticker))
    rows = (await db.execute(stmt.order_by(AnalystNote.updated_at.desc()))).scalars().all()
    return [
        AnalystNoteDTO(
            id=n.id,
            ticker=n.ticker,
            title=n.title,
            content=n.content,
            created_at=n.created_at,
            updated_at=n.updated_at,
        )
        for n in rows
    ]


@router.post("/notes", response_model=AnalystNoteDTO, status_code=201)
async def create_note(
    payload: AnalystNoteCreate,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AnalystNoteDTO:
    note = AnalystNote(
        user_id=user.id,
        ticker=sanitize_ticker(payload.ticker),
        title=sanitize_plain_text(payload.title),
        content=sanitize_plain_text(payload.content),
    )
    db.add(note)
    await db.commit()
    await db.refresh(note)
    return AnalystNoteDTO(
        id=note.id,
        ticker=note.ticker,
        title=note.title,
        content=note.content,
        created_at=note.created_at,
        updated_at=note.updated_at,
    )


@router.delete("/notes/{note_id}", status_code=204)
async def delete_note(
    note_id: int,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    res = await db.execute(
        delete(AnalystNote).where(
            AnalystNote.id == note_id, AnalystNote.user_id == user.id
        )
    )
    await db.commit()
    if res.rowcount == 0:
        raise HTTPException(status_code=404, detail="Note not found")


@router.patch("/preferences", response_model=UserDTO)
async def update_account_preferences(
    payload: AccountPreferencesUpdate,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> UserDTO:
    if payload.email_alerts_enabled is not None:
        user.email_alerts_enabled = payload.email_alerts_enabled
    if payload.in_app_alerts_enabled is not None:
        user.in_app_alerts_enabled = payload.in_app_alerts_enabled
    await db.commit()
    await db.refresh(user)
    return _to_dto(user)
