from datetime import UTC, datetime

from fastapi import APIRouter
from pydantic import BaseModel

from app.core.config import get_settings
from app.core.redis import ping_redis
from app.db.session import ping_postgres

router = APIRouter(tags=["health"])


class ServiceCheck(BaseModel):
    ok: bool
    detail: str | None = None


class PostgresCheck(ServiceCheck):
    has_pgvector: bool = False


class HealthResponse(BaseModel):
    status: str
    environment: str
    debug: bool
    timestamp: datetime
    postgres: PostgresCheck
    redis: ServiceCheck
    providers_configured: dict[str, bool | str]


@router.get("/health", response_model=HealthResponse)
async def get_health() -> HealthResponse:
    settings = get_settings()
    pg_ok, has_pgvector, pg_err = await ping_postgres()
    redis_ok, redis_err = await ping_redis()

    overall = "ok" if (pg_ok and has_pgvector and redis_ok) else "degraded"
    return HealthResponse(
        status=overall,
        environment=settings.environment,
        debug=settings.debug,
        timestamp=datetime.now(UTC),
        postgres=PostgresCheck(ok=pg_ok, has_pgvector=has_pgvector, detail=pg_err),
        redis=ServiceCheck(ok=redis_ok, detail=redis_err),
        providers_configured=settings.startup_provider_summary(),
    )
