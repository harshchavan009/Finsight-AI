import pytest
from fastapi import HTTPException
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings
from app.core.security import (
    create_access_token,
    decode_access_token,
    hash_password,
    sanitize_plain_text,
    sanitize_ticker,
    verify_password,
)
from app.core.security_middleware import _MEM_BUCKET
from app.main import create_app


def test_argon2_password_hashing_and_jwt():
    hashed = hash_password("StrongPassphrase!2026")
    assert hashed.startswith("$argon2id$")
    assert verify_password("StrongPassphrase!2026", hashed) is True
    assert verify_password("wrong-password", hashed) is False

    token = create_access_token(user_id=1, email="admin@finsight.local", role="admin")
    claims = decode_access_token(token)
    assert claims is not None
    assert claims["sub"] == "1"
    assert claims["role"] == "admin"


def test_input_sanitization_and_production_config_guard():
    assert sanitize_ticker(" aapl ") == "AAPL"
    assert sanitize_ticker("brk.b") == "BRK.B"
    with pytest.raises(HTTPException):
        sanitize_ticker("../../etc/passwd")
    with pytest.raises(HTTPException):
        sanitize_ticker("AAPL;DROP TABLE")

    cleaned = sanitize_plain_text("<script>alert(1)</script>\x00hello")
    assert "<script>" not in cleaned
    assert "\x00" not in cleaned

    with pytest.raises(ValueError):
        Settings(environment="production", debug=True, jwt_secret_key="a" * 40)

    with pytest.raises(ValueError):
        Settings(
            environment="production",
            debug=False,
            jwt_secret_key="finsight-dev-only-change-before-production",
        )


@pytest.mark.asyncio
async def test_security_headers_rbac_and_rate_limiting(monkeypatch):
    from app.core import security, security_middleware

    _MEM_BUCKET.clear()

    async def fail_redis():
        raise RuntimeError("use memory fallback in unit test")

    monkeypatch.setattr(security_middleware, "get_redis", fail_redis)

    app = create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Security headers present
        resp = await client.get("/api/v1/market/status")
        assert resp.status_code == 200
        assert resp.headers.get("X-Content-Type-Options") == "nosniff"
        assert resp.headers.get("X-Frame-Options") == "DENY"
        assert "X-RateLimit-Limit" in resp.headers

        # 2. Admin routes reject unauthenticated calls
        adm = await client.get("/api/v1/admin/overview")
        assert adm.status_code == 401

        probe = await client.post("/api/v1/providers/probe")
        assert probe.status_code == 401

        # 3. Analyst role rejected on admin route (403)
        from app.db.models import User

        async def fake_analyst():
            return User(id=2, email="analyst@example.com", password_hash="x", role="analyst", is_active=True)

        app.dependency_overrides[security.get_current_user] = fake_analyst
        adm_forbidden = await client.get("/api/v1/admin/overview")
        assert adm_forbidden.status_code == 403
        app.dependency_overrides.clear()

        # 4. Stricter LLM/sensitive route rate limit triggers 429 & covers new Phase 7/8 routes
        assert security_middleware._is_llm_or_sensitive_route("POST", "/api/v1/auth/password-reset/request")
        assert security_middleware._is_llm_or_sensitive_route("POST", "/api/v1/reports/rpt_123/share")
        assert security_middleware._is_llm_or_sensitive_route("POST", "/api/v1/alerts/1/evaluate")

        shared_resp = await client.get("/api/v1/reports/shared/invalid-token")
        assert shared_resp.headers.get("Cache-Control") == "no-store"

        _MEM_BUCKET.clear()
        for _ in range(15):
            r = await client.post("/api/v1/auth/login", json={"email": "a@b.com", "password": "short"})
            assert r.status_code == 422
        r_limited = await client.post("/api/v1/auth/login", json={"email": "a@b.com", "password": "short"})
        assert r_limited.status_code == 429
        assert r_limited.headers.get("Retry-After") == "60"
