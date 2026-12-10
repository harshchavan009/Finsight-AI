from datetime import UTC, datetime
from typing import Any

import httpx

from app.core.cache_utils import TTL_MARKET_SERIES_SECONDS, TTL_QUOTE_SECONDS, single_flight
from app.core.circuit_breaker import ProviderCircuitBreaker
from app.core.config import Settings, get_settings
from app.providers.base import (
    MarketDataProvider,
    ProviderNotConfiguredError,
    ProviderRateLimitError,
    ProviderUnavailableError,
    TickerNotFoundError,
)
from app.providers.schemas import (
    DataProvenance,
    EndpointCapability,
    NormalizedQuote,
    PriceBar,
)


class AlphaVantageProvider(MarketDataProvider):
    provider_id = "alpha_vantage"
    display_name = "Alpha Vantage"

    def __init__(
        self,
        settings: Settings | None = None,
        breaker: ProviderCircuitBreaker | None = None,
    ) -> None:
        self.settings = settings or get_settings()
        self.breaker = breaker or ProviderCircuitBreaker(
            "alpha_vantage", failure_threshold=3, recovery_timeout_seconds=60.0
        )

    def _require_key(self) -> str:
        if not self.settings.has_alpha_vantage_key:
            raise ProviderNotConfiguredError(
                self.provider_id,
                "ALPHA_VANTAGE_API_KEY is not configured in environment.",
            )
        return self.settings.alpha_vantage_api_key.strip()

    async def _request(self, params: dict[str, Any]) -> dict[str, Any]:
        api_key = self._require_key()
        if not self.breaker.allow_request():
            raise ProviderUnavailableError(
                self.provider_id,
                f"Alpha Vantage circuit breaker open: {self.breaker.last_error or 'recent failures'}",
            )
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(
                "https://www.alphavantage.co/query",
                params={**params, "apikey": api_key},
            )
        if resp.status_code != 200:
            self.breaker.record_failure(f"HTTP {resp.status_code}")
            raise ProviderUnavailableError(
                self.provider_id, f"Alpha Vantage returned HTTP {resp.status_code}", resp.status_code
            )
        data = resp.json()
        if "Note" in data or "Information" in data:
            msg = str(data.get("Note") or data.get("Information"))
            self.breaker.record_failure(msg)
            raise ProviderRateLimitError(self.provider_id, msg, 429)
        if "Error Message" in data:
            raise TickerNotFoundError(self.provider_id, str(data["Error Message"]), 404)
        self.breaker.record_success()
        return data

    async def probe_capabilities(self) -> list[EndpointCapability]:
        from app.providers.registry import provider_registry

        status = await provider_registry.probe_alpha_vantage()
        return status.capabilities

    async def get_quote(self, ticker: str) -> NormalizedQuote:
        symbol = ticker.upper().strip()

        async def _fetch() -> dict[str, Any]:
            data = await self._request({"function": "GLOBAL_QUOTE", "symbol": symbol})
            quote = data.get("Global Quote")
            if not quote or not quote.get("05. price"):
                raise TickerNotFoundError(self.provider_id, f"No quote for {symbol}", 404)
            return quote

        q = await single_flight.get_or_fetch(
            f"av:quote:{symbol}:v1", TTL_QUOTE_SECONDS, _fetch
        )
        pct_raw = str(q.get("10. change percent", "")).replace("%", "").strip()
        return NormalizedQuote(
            ticker=symbol,
            price=float(q["05. price"]),
            change=float(q["09. change"]) if q.get("09. change") else None,
            change_percent=float(pct_raw) if pct_raw else None,
            volume=int(q["06. volume"]) if q.get("06. volume") else None,
            day_high=float(q["03. high"]) if q.get("03. high") else None,
            day_low=float(q["04. low"]) if q.get("04. low") else None,
            previous_close=float(q["08. previous close"]) if q.get("08. previous close") else None,
            provenance=DataProvenance(
                source="alpha_vantage_global_quote",
                as_of=datetime.now(UTC),
                is_delayed=True,
                feed_type="end_of_day",
                currency="USD",
            ),
        )

    async def get_historical_prices(self, ticker: str, range_key: str = "1Y") -> list[PriceBar]:
        symbol = ticker.upper().strip()

        async def _fetch() -> dict[str, Any]:
            data = await self._request(
                {"function": "TIME_SERIES_DAILY", "symbol": symbol, "outputsize": "compact"}
            )
            return data.get("Time Series (Daily)", {})

        series = await single_flight.get_or_fetch(
            f"av:hist:{symbol}:v1", TTL_MARKET_SERIES_SECONDS, _fetch
        )
        bars: list[PriceBar] = []
        for dt_str, vals in series.items():
            bars.append(
                PriceBar(
                    timestamp=datetime.fromisoformat(dt_str).replace(tzinfo=UTC),
                    open=float(vals["1. open"]),
                    high=float(vals["2. high"]),
                    low=float(vals["3. low"]),
                    close=float(vals["4. close"]),
                    volume=int(vals["5. volume"]) if vals.get("5. volume") else None,
                )
            )
        bars.sort(key=lambda b: b.timestamp)
        return bars
