from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import (
    admin,
    agents,
    auth,
    companies,
    health,
    market,
    providers,
    rag,
    reports,
    stream,
    tickers,
    watchlist,
)
from app.core.config import get_settings
from app.core.redis import close_redis
from app.core.security_middleware import ApiRateLimitMiddleware, SecurityHeadersMiddleware
from app.providers.registry import provider_registry


@asynccontextmanager
async def lifespan(_: FastAPI):
    await provider_registry.probe_all(persist=True)
    yield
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
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

    app.include_router(health.router, prefix=settings.api_v1_prefix)
    app.include_router(auth.router, prefix=settings.api_v1_prefix)
    app.include_router(admin.router, prefix=settings.api_v1_prefix)
    app.include_router(providers.router, prefix=settings.api_v1_prefix)
    app.include_router(market.router, prefix=settings.api_v1_prefix)
    app.include_router(tickers.router, prefix=settings.api_v1_prefix)
    app.include_router(companies.router, prefix=settings.api_v1_prefix)
    app.include_router(rag.router, prefix=settings.api_v1_prefix)
    app.include_router(agents.router, prefix=settings.api_v1_prefix)
    app.include_router(reports.router, prefix=settings.api_v1_prefix)
    app.include_router(watchlist.router, prefix=settings.api_v1_prefix)
    app.include_router(stream.router, prefix=settings.api_v1_prefix)

    return app


app = create_app()
