import asyncio
from datetime import UTC, datetime
from typing import Any

import httpx
from pydantic import BaseModel

from app.core.cache_utils import TTL_MARKET_SERIES_SECONDS, single_flight
from app.core.circuit_breaker import ProviderCircuitBreaker
from app.core.config import Settings, get_settings
from app.providers.base import (
    ProviderNotConfiguredError,
    ProviderRateLimitError,
    ProviderUnavailableError,
)


class MacroIndicatorPoint(BaseModel):
    series_id: str
    label: str
    value: float | None = None
    previous_value: float | None = None
    delta: float | None = None
    unit: str
    observation_date: str | None = None
    source: str = "fred"
    as_of: datetime


class EconomicReleaseEvent(BaseModel):
    release_id: int
    release_name: str
    date: str
    source: str = "fred"


FRED_CORE_SERIES: list[tuple[str, str, str]] = [
    ("FEDFUNDS", "Effective Fed Funds Rate", "%"),
    ("DGS10", "10Y US Treasury Yield", "%"),
    ("T10Y2Y", "10Y minus 2Y Yield Spread", "%"),
    ("CPIAUCSL", "CPI All Urban Index", "Index"),
    ("UNRATE", "US Unemployment Rate", "%"),
]


class FredProvider:
    provider_id = "fred"
    display_name = "Federal Reserve Economic Data (FRED)"

    def __init__(
        self,
        settings: Settings | None = None,
        breaker: ProviderCircuitBreaker | None = None,
    ) -> None:
        self.settings = settings or get_settings()
        self.breaker = breaker or ProviderCircuitBreaker(
            "fred", failure_threshold=3, recovery_timeout_seconds=60.0
        )

    def _require_key(self) -> str:
        if not self.settings.has_fred_key:
            raise ProviderNotConfiguredError(
                self.provider_id,
                "FRED_API_KEY is not configured; Federal Reserve Economic Data macro series and release calendar are unavailable.",
            )
        return self.settings.fred_api_key.strip()

    async def _request(self, path: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        api_key = self._require_key()
        if not self.breaker.allow_request():
            raise ProviderUnavailableError(
                self.provider_id,
                f"FRED circuit breaker open: {self.breaker.last_error or 'recent failures'}",
            )

        url = f"{self.settings.fred_base_url.rstrip('/')}/{path.lstrip('/')}"
        req_params = {**(params or {}), "api_key": api_key, "file_type": "json"}
        last_exc: Exception | None = None

        for attempt in range(3):
            try:
                async with httpx.AsyncClient(timeout=12.0) as client:
                    resp = await client.get(url, params=req_params)
                if resp.status_code == 200:
                    self.breaker.record_success()
                    data = resp.json()
                    if isinstance(data, dict) and data.get("error_message"):
                        raise ProviderUnavailableError(
                            self.provider_id, str(data["error_message"]), resp.status_code
                        )
                    return data
                if resp.status_code in (400, 401, 403):
                    raise ProviderUnavailableError(
                        self.provider_id,
                        f"FRED request rejected (HTTP {resp.status_code}). Check FRED_API_KEY validity.",
                        resp.status_code,
                    )
                if resp.status_code == 429:
                    self.breaker.record_failure("FRED HTTP 429 rate limited")
                    if attempt < 2:
                        await asyncio.sleep(1.0 * (2**attempt))
                        continue
                    raise ProviderRateLimitError(
                        self.provider_id, "FRED API rate limit reached (HTTP 429).", 429
                    )
                if resp.status_code >= 500:
                    self.breaker.record_failure(f"FRED HTTP {resp.status_code}")
                    if attempt < 2:
                        await asyncio.sleep(0.6 * (2**attempt))
                        continue
                    raise ProviderUnavailableError(
                        self.provider_id, f"FRED server error (HTTP {resp.status_code}).", resp.status_code
                    )
                raise ProviderUnavailableError(
                    self.provider_id, f"Unexpected FRED HTTP {resp.status_code}.", resp.status_code
                )
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                last_exc = exc
                self.breaker.record_failure(str(exc))
                if attempt < 2:
                    await asyncio.sleep(0.5 * (2**attempt))
                    continue

        raise ProviderUnavailableError(
            self.provider_id, f"Network error reaching FRED: {last_exc}"
        )

    async def get_macro_strip(self) -> list[MacroIndicatorPoint]:
        self._require_key()

        async def _fetch_all() -> list[dict[str, Any]]:
            now = datetime.now(UTC)

            async def _fetch_one(series_id: str, label: str, unit: str) -> dict[str, Any]:
                data = await self._request(
                    "series/observations",
                    {
                        "series_id": series_id,
                        "sort_order": "desc",
                        "limit": 4,
                    },
                )
                observations = [
                    obs
                    for obs in (data.get("observations") or [])
                    if str(obs.get("value", "")).strip() not in ("", ".")
                ]
                latest_val: float | None = None
                prev_val: float | None = None
                obs_date: str | None = None
                if observations:
                    obs_date = str(observations[0].get("date") or "") or None
                    try:
                        latest_val = float(observations[0]["value"])
                    except (KeyError, ValueError, TypeError):
                        latest_val = None
                if len(observations) > 1:
                    try:
                        prev_val = float(observations[1]["value"])
                    except (KeyError, ValueError, TypeError):
                        prev_val = None
                delta = (
                    round(latest_val - prev_val, 4)
                    if latest_val is not None and prev_val is not None
                    else None
                )
                return MacroIndicatorPoint(
                    series_id=series_id,
                    label=label,
                    value=latest_val,
                    previous_value=prev_val,
                    delta=delta,
                    unit=unit,
                    observation_date=obs_date,
                    source="fred",
                    as_of=now,
                ).model_dump(mode="json")

            return list(
                await asyncio.gather(
                    *(_fetch_one(sid, lbl, unit) for sid, lbl, unit in FRED_CORE_SERIES)
                )
            )

        rows = await single_flight.get_or_fetch(
            "fred:macro_strip:v1", TTL_MARKET_SERIES_SECONDS, _fetch_all
        )
        return [MacroIndicatorPoint.model_validate(r) for r in rows]

    async def get_release_calendar(self, limit: int = 12) -> list[EconomicReleaseEvent]:
        self._require_key()

        async def _fetch() -> list[dict[str, Any]]:
            data = await self._request(
                "releases/dates",
                {"limit": limit, "sort_order": "desc", "include_release_dates_with_no_data": "true"},
            )
            items = data.get("release_dates") or []
            out: list[dict[str, Any]] = []
            for row in items[:limit]:
                rid = row.get("release_id")
                name = str(row.get("release_name") or "").strip()
                dt = str(row.get("date") or "").strip()
                if rid is None or not name or not dt:
                    continue
                out.append(
                    EconomicReleaseEvent(
                        release_id=int(rid),
                        release_name=name,
                        date=dt,
                        source="fred",
                    ).model_dump(mode="json")
                )
            return out

        rows = await single_flight.get_or_fetch(
            f"fred:releases:{limit}:v1", TTL_MARKET_SERIES_SECONDS, _fetch
        )
        return [EconomicReleaseEvent.model_validate(r) for r in rows]
