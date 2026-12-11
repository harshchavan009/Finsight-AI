import pytest
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings
from app.providers.base import ProviderNotConfiguredError
from app.providers.fred import FredProvider


@pytest.mark.asyncio
async def test_fred_provider_unconfigured_raises_explicitly():
    provider = FredProvider(settings=Settings(fred_api_key=""))
    with pytest.raises(ProviderNotConfiguredError) as exc_info:
        await provider.get_macro_strip()
    assert exc_info.value.provider == "fred"
    assert "FRED_API_KEY" in exc_info.value.message


@pytest.mark.asyncio
async def test_fred_provider_configured_parses_series(monkeypatch):
    provider = FredProvider(settings=Settings(fred_api_key="fred-test-key"))

    async def fake_request(path: str, params=None):
        sid = (params or {}).get("series_id", "FEDFUNDS")
        return {
            "observations": [
                {"date": "2026-12-01", "value": "4.25" if sid == "FEDFUNDS" else "3.90"},
                {"date": "2026-11-01", "value": "4.50" if sid == "FEDFUNDS" else "4.00"},
            ]
        }

    monkeypatch.setattr(provider, "_request", fake_request)
    from app.providers import fred as fred_mod

    async def direct_get_or_fetch(key, ttl, fetcher):
        return await fetcher()

    monkeypatch.setattr(fred_mod.single_flight, "get_or_fetch", direct_get_or_fetch)
    items = await provider.get_macro_strip()
    assert len(items) == 5
    fed = next(i for i in items if i.series_id == "FEDFUNDS")
    assert fed.value == pytest.approx(4.25)
    assert fed.delta == pytest.approx(-0.25)


@pytest.mark.asyncio
async def test_google_oauth_unconfigured_reports_honestly():
    from app.main import create_app

    app = create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/api/v1/auth/oauth/google/url")
        assert resp.status_code == 200
        body = resp.json()
        assert body["configured"] is False
        assert body["authorize_url"] is None
        assert "GOOGLE_CLIENT_ID" in body["message"]
