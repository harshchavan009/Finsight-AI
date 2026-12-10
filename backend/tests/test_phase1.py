import time
from datetime import UTC, datetime

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.circuit_breaker import ProviderCircuitBreaker
from app.core.config import Settings
from app.core.rate_limiter import AsyncTokenBucketRateLimiter
from app.main import create_app
from app.providers.schemas import DataProvenance, NormalizedQuote, ProviderStatus


def test_secret_masking():
    assert Settings.mask_secret("") == "not_configured"
    assert Settings.mask_secret("   ") == "not_configured"
    assert Settings.mask_secret("abc") == "configured (***)"
    assert Settings.mask_secret("sk-1234567890") == "configured (sk***90)"


def test_sec_user_agent_validation():
    with pytest.raises(ValueError):
        Settings(sec_edgar_user_agent="FinSightAI/1.0")

    s = Settings(sec_edgar_user_agent="FinSightAI/1.0 (analyst@example.com)")
    assert "@" in s.sec_edgar_user_agent


@pytest.mark.asyncio
async def test_rate_limiter_enforces_rps():
    limiter = AsyncTokenBucketRateLimiter(rate_per_second=10.0, capacity=2.0)
    t0 = time.monotonic()
    for _ in range(4):
        await limiter.acquire()
    elapsed = time.monotonic() - t0
    assert elapsed >= 0.15


def test_circuit_breaker_transitions():
    cb = ProviderCircuitBreaker("test_provider", failure_threshold=2, recovery_timeout_seconds=0.05)
    assert cb.state == "closed"
    assert cb.allow_request() is True

    cb.record_failure("timeout 1")
    assert cb.state == "closed"

    cb.record_failure("timeout 2")
    assert cb.state == "open"
    assert cb.allow_request() is False

    time.sleep(0.06)
    assert cb.state == "half_open"
    assert cb.allow_request() is True

    cb.record_success()
    assert cb.state == "closed"
    assert cb.failure_count == 0


def test_normalized_quote_schema():
    now = datetime.now(UTC)
    quote = NormalizedQuote(
        ticker="AAPL",
        price=228.5,
        provenance=DataProvenance(
            source="fmp",
            as_of=now,
            is_delayed=True,
            feed_type="delayed",
            currency="USD",
        ),
    )
    assert quote.ticker == "AAPL"
    assert quote.provenance.is_delayed is True


@pytest.mark.asyncio
async def test_health_and_provider_status_endpoints(monkeypatch):
    from app.api.routes import health as health_routes
    from app.api.routes import providers as provider_routes

    async def fake_pg():
        return True, True, None

    async def fake_redis():
        return True, None

    async def fake_statuses():
        return [
            ProviderStatus(
                provider_id="sec_edgar",
                name="SEC EDGAR",
                category="filings",
                configured=True,
                key_hint="User-Agent: FinSightAI/1.0 (research@finsight-ai.local)",
                circuit_state="closed",
                rate_limit_rule="8 req/s token bucket",
                capabilities=[],
                checked_at=datetime.now(UTC),
            )
        ]

    monkeypatch.setattr(health_routes, "ping_postgres", fake_pg)
    monkeypatch.setattr(health_routes, "ping_redis", fake_redis)
    monkeypatch.setattr(provider_routes.provider_registry, "get_statuses", fake_statuses)

    app = create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        h_resp = await client.get("/api/v1/health")
        assert h_resp.status_code == 200
        assert h_resp.json()["status"] == "ok"
        assert h_resp.json()["postgres"]["has_pgvector"] is True

        p_resp = await client.get("/api/v1/providers/status")
        assert p_resp.status_code == 200
        data = p_resp.json()
        assert len(data["providers"]) == 1
        assert data["providers"][0]["provider_id"] == "sec_edgar"
