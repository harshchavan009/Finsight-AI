from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.core.security import require_admin
from app.db.models import User
from app.providers.registry import provider_registry
from app.providers.schemas import ProviderStatus

router = APIRouter(prefix="/providers", tags=["providers"])


class ProviderStatusResponse(BaseModel):
    checked_at: datetime
    providers: list[ProviderStatus]


@router.get("/status", response_model=ProviderStatusResponse)
async def get_provider_status() -> ProviderStatusResponse:
    statuses = await provider_registry.get_statuses()
    return ProviderStatusResponse(
        checked_at=datetime.now(UTC),
        providers=statuses,
    )


@router.post("/probe", response_model=ProviderStatusResponse)
async def run_provider_probe(
    _admin: Annotated[User, Depends(require_admin)],
) -> ProviderStatusResponse:
    statuses = await provider_registry.probe_all(persist=True)
    return ProviderStatusResponse(
        checked_at=datetime.now(UTC),
        providers=statuses,
    )
