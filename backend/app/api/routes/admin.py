from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import require_admin
from app.db.models import (
    AgentRun,
    CompanyTicker,
    DocumentChunk,
    IngestedDocument,
    ResearchReport,
    User,
    WatchlistItem,
)
from app.db.session import get_db
from app.providers.registry import provider_registry
from app.providers.schemas import ProviderStatus

router = APIRouter(prefix="/admin", tags=["admin"])


class AdminOverviewResponse(BaseModel):
    as_of: datetime
    admin_email: str
    counts: dict[str, int]


@router.get("/overview", response_model=AdminOverviewResponse)
async def get_admin_overview(
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AdminOverviewResponse:
    counts = {
        "users": int((await db.execute(select(func.count(User.id)))).scalar_one()),
        "company_tickers": int(
            (await db.execute(select(func.count(CompanyTicker.ticker)))).scalar_one()
        ),
        "watchlist_items": int(
            (await db.execute(select(func.count(WatchlistItem.ticker)))).scalar_one()
        ),
        "ingested_documents": int(
            (await db.execute(select(func.count(IngestedDocument.id)))).scalar_one()
        ),
        "document_chunks": int(
            (await db.execute(select(func.count(DocumentChunk.id)))).scalar_one()
        ),
        "agent_runs": int((await db.execute(select(func.count(AgentRun.id)))).scalar_one()),
        "research_reports": int(
            (await db.execute(select(func.count(ResearchReport.id)))).scalar_one()
        ),
    }
    return AdminOverviewResponse(
        as_of=datetime.now(UTC),
        admin_email=admin.email,
        counts=counts,
    )


@router.post("/providers/probe", response_model=list[ProviderStatus])
async def admin_probe_providers(
    _admin: Annotated[User, Depends(require_admin)],
) -> list[ProviderStatus]:
    return await provider_registry.probe_all(persist=True)
