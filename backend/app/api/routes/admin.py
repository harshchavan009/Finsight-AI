from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.routes.auth import UserDTO, _to_dto
from app.core.config import get_settings
from app.core.redis import get_redis
from app.core.security import require_admin
from app.db.models import (
    AgentRun,
    AlertRule,
    CompanyTicker,
    DocumentChunk,
    IngestedDocument,
    Notification,
    ResearchReport,
    User,
    WatchlistItem,
)
from app.db.session import get_db
from app.providers.registry import provider_registry
from app.providers.schemas import ProviderStatus
from app.services.alerts import alert_evaluator
from app.services.quote_poller import quote_poller

router = APIRouter(prefix="/admin", tags=["admin"])


class AdminOverviewResponse(BaseModel):
    as_of: datetime
    admin_email: str
    counts: dict[str, int]


class RateLimitBucketEntry(BaseModel):
    key: str
    bucket_type: str
    count: int
    limit: int
    ttl_seconds: int | None = None


class BackgroundJobStatus(BaseModel):
    name: str
    running: bool
    interval_seconds: int
    tracked_count: int
    last_run_at: datetime | None = None
    detail: str


class AgentQueueSummary(BaseModel):
    running: int
    paused_for_review: int
    completed: int
    failed: int


class AdminTelemetryResponse(BaseModel):
    as_of: datetime
    redis_connected: bool
    api_rate_limit_per_min: int
    llm_rate_limit_per_min: int
    active_rate_limit_buckets: list[RateLimitBucketEntry]
    jobs: list[BackgroundJobStatus]
    agent_queue: AgentQueueSummary


class AdminUserUpdate(BaseModel):
    role: Literal["analyst", "admin"] | None = None
    is_active: bool | None = None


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
        "alert_rules": int((await db.execute(select(func.count(AlertRule.id)))).scalar_one()),
        "notifications": int((await db.execute(select(func.count(Notification.id)))).scalar_one()),
    }
    return AdminOverviewResponse(
        as_of=datetime.now(UTC),
        admin_email=admin.email,
        counts=counts,
    )


@router.get("/telemetry", response_model=AdminTelemetryResponse)
async def get_admin_telemetry(
    _admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AdminTelemetryResponse:
    settings = get_settings()
    redis_connected = False
    buckets: list[RateLimitBucketEntry] = []
    try:
        client = await get_redis()
        await client.ping()
        redis_connected = True
        cursor = 0
        scanned_keys: list[str] = []
        while len(scanned_keys) < 30:
            cursor, batch = await client.scan(cursor=cursor, match="rl:*", count=50)
            scanned_keys.extend(batch)
            if cursor == 0:
                break
        for key in scanned_keys[:30]:
            raw_val = await client.get(key)
            ttl_val = await client.ttl(key)
            parts = str(key).split(":", 2)
            b_type = parts[1] if len(parts) > 1 else "api"
            b_limit = (
                settings.llm_rate_limit_per_min if b_type == "llm" else settings.api_rate_limit_per_min
            )
            buckets.append(
                RateLimitBucketEntry(
                    key=str(key),
                    bucket_type=b_type,
                    count=int(raw_val or 0),
                    limit=b_limit,
                    ttl_seconds=int(ttl_val) if ttl_val and ttl_val >= 0 else None,
                )
            )
    except Exception:
        redis_connected = False

    active_rules = int(
        (await db.execute(select(func.count(AlertRule.id)).where(AlertRule.is_active.is_(True)))).scalar_one()
    )
    running_agents = int(
        (await db.execute(select(func.count(AgentRun.id)).where(AgentRun.status == "running"))).scalar_one()
    )
    paused_agents = int(
        (
            await db.execute(
                select(func.count(AgentRun.id)).where(AgentRun.status == "paused_for_review")
            )
        ).scalar_one()
    )
    completed_agents = int(
        (await db.execute(select(func.count(AgentRun.id)).where(AgentRun.status == "completed"))).scalar_one()
    )
    failed_agents = int(
        (await db.execute(select(func.count(AgentRun.id)).where(AgentRun.status == "failed"))).scalar_one()
    )

    poller_task = getattr(quote_poller, "_task", None)
    poller_running = bool(poller_task is not None and not poller_task.done())
    tracked_tickers = sorted(getattr(quote_poller, "_tracked", set()))

    alert_task = getattr(alert_evaluator, "_task", None)
    alert_running = bool(alert_task is not None and not alert_task.done())

    jobs = [
        BackgroundJobStatus(
            name="QuotePollerService",
            running=poller_running,
            interval_seconds=quote_poller.poll_interval_seconds,
            tracked_count=len(tracked_tickers),
            last_run_at=None,
            detail=(
                f"Tracking {len(tracked_tickers)} ticker(s): {', '.join(tracked_tickers[:8])}"
                if tracked_tickers
                else "Idle until watchlist or quote stream connects"
            ),
        ),
        BackgroundJobStatus(
            name="AlertEvaluatorService",
            running=alert_running,
            interval_seconds=alert_evaluator.poll_interval_seconds,
            tracked_count=active_rules,
            last_run_at=alert_evaluator.last_cycle_at,
            detail=(
                f"{active_rules} active rule(s); last cycle evaluated={alert_evaluator.last_cycle_evaluated}, "
                f"triggered={alert_evaluator.last_cycle_triggered}"
            ),
        ),
    ]

    return AdminTelemetryResponse(
        as_of=datetime.now(UTC),
        redis_connected=redis_connected,
        api_rate_limit_per_min=settings.api_rate_limit_per_min,
        llm_rate_limit_per_min=settings.llm_rate_limit_per_min,
        active_rate_limit_buckets=buckets,
        jobs=jobs,
        agent_queue=AgentQueueSummary(
            running=running_agents,
            paused_for_review=paused_agents,
            completed=completed_agents,
            failed=failed_agents,
        ),
    )


@router.get("/users", response_model=list[UserDTO])
async def admin_list_users(
    _admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[UserDTO]:
    rows = (await db.execute(select(User).order_by(User.id.asc()))).scalars().all()
    return [_to_dto(u) for u in rows]


@router.patch("/users/{user_id}", response_model=UserDTO)
async def admin_update_user(
    user_id: int,
    payload: AdminUserUpdate,
    admin: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> UserDTO:
    target = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if target is None:
        raise HTTPException(status_code=404, detail="User not found")
    if target.id == admin.id:
        if payload.role is not None and payload.role != "admin":
            raise HTTPException(status_code=400, detail="Cannot remove your own admin role")
        if payload.is_active is False:
            raise HTTPException(status_code=400, detail="Cannot deactivate your own account")

    if payload.role is not None:
        target.role = payload.role
    if payload.is_active is not None:
        target.is_active = payload.is_active
    await db.commit()
    await db.refresh(target)
    return _to_dto(target)


@router.post("/providers/probe", response_model=list[ProviderStatus])
async def admin_probe_providers(
    _admin: Annotated[User, Depends(require_admin)],
) -> list[ProviderStatus]:
    return await provider_registry.probe_all(persist=True)
