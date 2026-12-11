import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import (
    account,
    admin,
    agents,
    alerts,
    auth,
    companies,
    health,
    market,
    providers,
    rag,
    reports,
    screener,
    stream,
    tickers,
    watchlist,
)
from app.core.config import get_settings
from app.core.redis import close_redis
from app.core.security_middleware import ApiRateLimitMiddleware, SecurityHeadersMiddleware
from app.providers.registry import provider_registry
from app.services.alerts import alert_evaluator
from app.services.quote_poller import quote_poller

logger = logging.getLogger("finsight.startup")


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings = get_settings()
    summary = settings.startup_provider_summary()
    logger.info(
        "FinSight AI startup self-check | env=%s | debug=%s | providers=%s",
        settings.environment,
        settings.debug,
        summary,
    )
    print(f"[FinSight Startup Self-Check] env={settings.environment} providers={summary}", flush=True)
    try:
        await asyncio.wait_for(provider_registry.probe_all(persist=True), timeout=8.0)
    except Exception as exc:
        logger.warning("Startup provider probe timed out or failed: %s", exc)
    quote_poller.start()
    alert_evaluator.start()
    yield
    await alert_evaluator.stop()
    await quote_poller.stop()
    await close_redis()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="FinSight AI API",
        description="Autonomous financial and earnings analyst backend API",
        version="0.1.0",
        debug=settings.debug,
        docs_url=None if settings.environment == "production" else "/docs",
        redoc_url=None if settings.environment == "production" else "/redoc",
        lifespan=lifespan,
    )

    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(ApiRateLimitMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

    app.include_router(health.router)
    app.include_router(health.router, prefix=settings.api_v1_prefix)
    app.include_router(auth.router, prefix=settings.api_v1_prefix)
    app.include_router(account.router, prefix=settings.api_v1_prefix)
    app.include_router(admin.router, prefix=settings.api_v1_prefix)
    app.include_router(providers.router, prefix=settings.api_v1_prefix)
    app.include_router(market.router, prefix=settings.api_v1_prefix)
    app.include_router(tickers.router, prefix=settings.api_v1_prefix)
    app.include_router(companies.router, prefix=settings.api_v1_prefix)
    app.include_router(rag.router, prefix=settings.api_v1_prefix)
    app.include_router(agents.router, prefix=settings.api_v1_prefix)
    app.include_router(reports.router, prefix=settings.api_v1_prefix)
    app.include_router(screener.router, prefix=settings.api_v1_prefix)
    app.include_router(watchlist.router, prefix=settings.api_v1_prefix)
    app.include_router(alerts.router, prefix=settings.api_v1_prefix)
    app.include_router(stream.router, prefix=settings.api_v1_prefix)

    return app


app = create_app()
