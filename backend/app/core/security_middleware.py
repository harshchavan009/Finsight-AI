import time
from collections import defaultdict

from fastapi import Request, Response
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.config import get_settings
from app.core.redis import get_redis

AUTH_RATE_LIMIT_PATHS = (
    "/api/v1/auth/login",
    "/api/v1/auth/register",
    "/api/v1/auth/password-reset/request",
    "/api/v1/auth/password-reset/confirm",
    "/api/v1/auth/password-change",
    "/api/v1/auth/verify-email/request",
    "/api/v1/auth/verify-email/confirm",
    "/api/v1/auth/oauth/google/url",
    "/api/v1/auth/oauth/google/callback",
)

# Fallback in-memory counter used only when Redis is unavailable (e.g. isolated unit tests)
_MEM_BUCKET: dict[str, tuple[int, float]] = defaultdict(lambda: (0, 0.0))


def _classify_rate_limit_bucket(method: str, path: str) -> str:
    m = method.upper()
    if path in AUTH_RATE_LIMIT_PATHS:
        return "auth"
    if m == "POST" and path.startswith("/api/v1/companies/") and path.endswith(
        ("/rag/ask", "/rag/ingest", "/agents/run", "/reports")
    ):
        return "llm"
    if m == "POST" and (
        (path.startswith("/api/v1/reports/") and path.endswith("/share"))
        or (path.startswith("/api/v1/alerts/") and path.endswith("/evaluate"))
    ):
        return "ops"
    return "api"


def _is_llm_or_sensitive_route(method: str, path: str) -> bool:
    return _classify_rate_limit_bucket(method, path) != "api"


async def _check_rate_limit(key: str, limit: int, window_seconds: int = 60) -> tuple[bool, int]:
    try:
        client = await get_redis()
        current = await client.incr(key)
        if current == 1:
            await client.expire(key, window_seconds)
        remaining = max(0, limit - int(current))
        return int(current) <= limit, remaining
    except Exception:
        now = time.monotonic()
        count, reset_at = _MEM_BUCKET[key]
        if now >= reset_at:
            count = 0
            reset_at = now + window_seconds
        count += 1
        _MEM_BUCKET[key] = (count, reset_at)
        return count <= limit, max(0, limit - count)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        settings = get_settings()
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        response.headers["X-XSS-Protection"] = "0"
        if settings.environment == "production":
            response.headers["Strict-Transport-Security"] = (
                "max-age=31536000; includeSubDomains; preload"
            )
        if (
            request.url.path.startswith("/api/v1/auth")
            or request.url.path.startswith("/api/v1/admin")
            or request.url.path.startswith("/api/v1/reports/shared/")
        ):
            response.headers["Cache-Control"] = "no-store"
        return response


class ApiRateLimitMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        path = request.url.path
        if not path.startswith("/api/v1") or path == "/api/v1/health":
            return await call_next(request)

        settings = get_settings()
        client_ip = (
            request.headers.get("x-forwarded-for", "").split(",")[0].strip()
            or (request.client.host if request.client else "unknown")
        )
        bucket_type = _classify_rate_limit_bucket(request.method, path)
        sensitive = bucket_type != "api"
        limit = (
            settings.llm_rate_limit_per_min if sensitive else settings.api_rate_limit_per_min
        )
        minute_slot = int(time.time() // 60)
        rl_key = f"rl:{bucket_type}:{client_ip}:{minute_slot}"

        allowed, remaining = await _check_rate_limit(rl_key, limit=limit, window_seconds=60)
        if not allowed:
            return JSONResponse(
                status_code=429,
                content={
                    "detail": f"Rate limit exceeded ({limit} requests/min for {bucket_type} endpoints)."
                },
                headers={
                    "Retry-After": "60",
                    "X-RateLimit-Limit": str(limit),
                    "X-RateLimit-Remaining": "0",
                },
            )

        response = await call_next(request)
        response.headers["X-RateLimit-Limit"] = str(limit)
        response.headers["X-RateLimit-Remaining"] = str(remaining)
        return response
