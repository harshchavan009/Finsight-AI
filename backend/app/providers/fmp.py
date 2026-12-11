import asyncio
from datetime import UTC, datetime
from typing import Any

import httpx

from app.core.cache_utils import (
    TTL_FILINGS_SECONDS,
    TTL_MARKET_SERIES_SECONDS,
    TTL_QUOTE_SECONDS,
    single_flight,
)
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
    CompanyProfile,
    DataProvenance,
    EarningsEvent,
    EndpointCapability,
    FinancialStatement,
    NormalizedQuote,
    PeerMetricRow,
    PriceBar,
    StatementLineItem,
    TranscriptDocument,
)


class FmpProvider(MarketDataProvider):
    provider_id = "fmp"
    display_name = "Financial Modeling Prep (FMP)"

    def __init__(
        self,
        settings: Settings | None = None,
        breaker: ProviderCircuitBreaker | None = None,
    ) -> None:
        self.settings = settings or get_settings()
        self.breaker = breaker or ProviderCircuitBreaker(
            "fmp", failure_threshold=3, recovery_timeout_seconds=60.0
        )

    def _require_key(self) -> str:
        if not self.settings.has_fmp_key:
            raise ProviderNotConfiguredError(
                self.provider_id,
                "FMP_API_KEY is not configured in environment; FMP market data is unavailable.",
            )
        return self.settings.fmp_api_key.strip()

    async def _request(self, path: str, params: dict[str, Any] | None = None) -> Any:
        api_key = self._require_key()
        if not self.breaker.allow_request():
            raise ProviderUnavailableError(
                self.provider_id,
                f"FMP circuit breaker open: {self.breaker.last_error or 'recent failures'}",
            )

        url = f"{self.settings.fmp_base_url}/{path.lstrip('/')}"
        req_params = {**(params or {}), "apikey": api_key}
        last_exc: Exception | None = None

        for attempt in range(3):
            try:
                async with httpx.AsyncClient(timeout=15.0) as client:
                    resp = await client.get(url, params=req_params)
                if resp.status_code == 200:
                    payload = resp.json()
                    if isinstance(payload, dict) and payload.get("Error Message"):
                        msg = str(payload["Error Message"])
                        raise ProviderUnavailableError(self.provider_id, msg, 403)
                    self.breaker.record_success()
                    return payload
                if resp.status_code in (401, 402, 403):
                    raise ProviderUnavailableError(
                        self.provider_id,
                        f"FMP endpoint '{path}' is unavailable on the current plan (HTTP {resp.status_code}).",
                        resp.status_code,
                    )
                if resp.status_code == 429:
                    self.breaker.record_failure("FMP HTTP 429 rate limited")
                    if attempt < 2:
                        await asyncio.sleep(1.0 * (2**attempt))
                        continue
                    raise ProviderRateLimitError(
                        self.provider_id, "FMP API rate limit reached (HTTP 429).", 429
                    )
                if resp.status_code >= 500:
                    self.breaker.record_failure(f"FMP HTTP {resp.status_code}")
                    if attempt < 2:
                        await asyncio.sleep(0.6 * (2**attempt))
                        continue
                    raise ProviderUnavailableError(
                        self.provider_id, f"FMP upstream error HTTP {resp.status_code}.", resp.status_code
                    )
                raise ProviderUnavailableError(
                    self.provider_id, f"FMP returned HTTP {resp.status_code}.", resp.status_code
                )
            except (
                ProviderNotConfiguredError,
                ProviderUnavailableError,
                ProviderRateLimitError,
            ):
                raise
            except httpx.RequestError as exc:
                last_exc = exc
                self.breaker.record_failure(str(exc))
                if attempt < 2:
                    await asyncio.sleep(0.5 * (2**attempt))
                    continue

        raise ProviderUnavailableError(self.provider_id, f"Failed reaching FMP: {last_exc}")

    async def probe_capabilities(self) -> list[EndpointCapability]:
        from app.providers.registry import provider_registry

        status = await provider_registry.probe_fmp()
        return status.capabilities

    async def get_quote(self, ticker: str) -> NormalizedQuote:
        symbol = ticker.upper().strip()

        async def _fetch() -> dict[str, Any]:
            data = await self._request("quote", {"symbol": symbol})
            if not isinstance(data, list) or not data:
                raise TickerNotFoundError(self.provider_id, f"No FMP quote found for {symbol}", 404)
            return data[0]

        raw = await single_flight.get_or_fetch(
            f"fmp:quote:{symbol}:v1", TTL_QUOTE_SECONDS, _fetch
        )
        ts = raw.get("timestamp")
        as_of = (
            datetime.fromtimestamp(int(ts), tz=UTC)
            if isinstance(ts, (int, float))
            else datetime.now(UTC)
        )
        return NormalizedQuote(
            ticker=symbol,
            price=float(raw["price"]),
            change=float(raw["change"]) if raw.get("change") is not None else None,
            change_percent=float(raw["changePercentage"])
            if raw.get("changePercentage") is not None
            else (
                float(raw["changesPercentage"])
                if raw.get("changesPercentage") is not None
                else None
            ),
            volume=int(raw["volume"]) if raw.get("volume") is not None else None,
            market_cap=float(raw["marketCap"]) if raw.get("marketCap") is not None else None,
            day_high=float(raw["dayHigh"]) if raw.get("dayHigh") is not None else None,
            day_low=float(raw["dayLow"]) if raw.get("dayLow") is not None else None,
            previous_close=float(raw["previousClose"])
            if raw.get("previousClose") is not None
            else None,
            exchange=raw.get("exchange"),
            provenance=DataProvenance(
                source="fmp_quote",
                as_of=as_of,
                is_delayed=True,
                feed_type="delayed",
                currency="USD",
            ),
        )

    async def get_historical_prices(self, ticker: str, range_key: str = "1Y") -> list[PriceBar]:
        symbol = ticker.upper().strip()

        async def _fetch() -> list[dict[str, Any]]:
            data = await self._request("historical-price-eod/full", {"symbol": symbol})
            if isinstance(data, dict) and "historical" in data:
                return data["historical"]
            if isinstance(data, list):
                return data
            return []

        rows = await single_flight.get_or_fetch(
            f"fmp:hist:{symbol}:v1", TTL_MARKET_SERIES_SECONDS, _fetch
        )
        bars: list[PriceBar] = []
        for row in rows:
            dt_str = row.get("date")
            if not dt_str:
                continue
            bars.append(
                PriceBar(
                    timestamp=datetime.fromisoformat(str(dt_str)[:10]).replace(tzinfo=UTC),
                    open=float(row.get("open", row["close"])),
                    high=float(row.get("high", row["close"])),
                    low=float(row.get("low", row["close"])),
                    close=float(row["close"]),
                    volume=int(row["volume"]) if row.get("volume") is not None else None,
                )
            )
        bars.sort(key=lambda b: b.timestamp)
        return bars

    async def get_company_profile(self, ticker: str) -> CompanyProfile:
        symbol = ticker.upper().strip()

        async def _fetch() -> dict[str, Any]:
            data = await self._request("profile", {"symbol": symbol})
            if not isinstance(data, list) or not data:
                raise TickerNotFoundError(self.provider_id, f"No FMP profile found for {symbol}", 404)
            return data[0]

        raw = await single_flight.get_or_fetch(
            f"fmp:profile:{symbol}:v1", TTL_FILINGS_SECONDS, _fetch
        )
        return CompanyProfile(
            ticker=symbol,
            name=str(raw.get("companyName") or symbol),
            cik=str(raw["cik"]).zfill(10) if raw.get("cik") else None,
            exchange=raw.get("exchange"),
            sector=raw.get("sector"),
            industry=raw.get("industry"),
            website=raw.get("website"),
            description=raw.get("description"),
            currency=str(raw.get("currency") or "USD"),
            provenance=DataProvenance(
                source="fmp_profile",
                as_of=datetime.now(UTC),
                is_delayed=True,
                feed_type="delayed",
                currency=str(raw.get("currency") or "USD"),
            ),
        )

    async def get_financial_statements(
        self,
        ticker: str,
        statement_type: str,
        period_type: str = "annual",
    ) -> list[FinancialStatement]:
        symbol = ticker.upper().strip()
        endpoint_map = {
            "income_statement": "income-statement",
            "balance_sheet": "balance-sheet-statement",
            "cash_flow": "cash-flow-statement",
        }
        ep = endpoint_map[statement_type]
        period_param = "quarter" if period_type == "quarterly" else "annual"

        async def _fetch() -> list[dict[str, Any]]:
            data = await self._request(ep, {"symbol": symbol, "period": period_param, "limit": 8})
            return data if isinstance(data, list) else []

        rows = await single_flight.get_or_fetch(
            f"fmp:{ep}:{symbol}:{period_param}:v1", TTL_FILINGS_SECONDS, _fetch
        )
        now = datetime.now(UTC)
        statements: list[FinancialStatement] = []
        for row in rows:
            currency = str(row.get("reportedCurrency") or "USD")
            fy = int(str(row.get("calendarYear") or row.get("fiscalYear") or row.get("date", "0000")[:4]))
            fp = str(row.get("period") or ("FY" if period_type == "annual" else "Q"))
            items: list[StatementLineItem] = []
            for key, value in row.items():
                if isinstance(value, (int, float)) and not isinstance(value, bool):
                    items.append(
                        StatementLineItem(
                            key=key,
                            label=key,
                            value=float(value),
                            currency=currency,
                            unit=currency,
                            filed_date=row.get("filingDate"),
                        )
                    )
            statements.append(
                FinancialStatement(
                    ticker=symbol,
                    statement_type=statement_type,  # type: ignore[arg-type]
                    period_type=period_type,  # type: ignore[arg-type]
                    fiscal_year=fy,
                    fiscal_period=fp,
                    period_end=str(row.get("date", "")),
                    filed_date=row.get("filingDate"),
                    currency=currency,
                    items=items,
                    provenance=DataProvenance(
                        source=f"fmp_{ep}",
                        as_of=now,
                        is_delayed=True,
                        feed_type="filing",
                        fiscal_period=f"{fy} {fp}",
                        currency=currency,
                    ),
                )
            )
        return statements

    async def get_earnings(self, ticker: str) -> list[EarningsEvent]:
        symbol = ticker.upper().strip()

        async def _fetch() -> list[dict[str, Any]]:
            data = await self._request("earnings", {"symbol": symbol, "limit": 12})
            return data if isinstance(data, list) else []

        rows = await single_flight.get_or_fetch(
            f"fmp:earnings:{symbol}:v1", TTL_MARKET_SERIES_SECONDS, _fetch
        )
        now = datetime.now(UTC)
        events: list[EarningsEvent] = []
        for row in rows:
            eps_act = row.get("epsActual")
            eps_est = row.get("epsEstimated")
            rev_act = row.get("revenueActual")
            rev_est = row.get("revenueEstimated")
            eps_surp = (
                round(float(eps_act) - float(eps_est), 4)
                if eps_act is not None and eps_est is not None
                else None
            )
            eps_surp_pct = (
                round((eps_surp / abs(float(eps_est))) * 100.0, 2)
                if eps_surp is not None and eps_est not in (None, 0)
                else None
            )
            rev_surp = (
                round(float(rev_act) - float(rev_est), 2)
                if rev_act is not None and rev_est is not None
                else None
            )
            rev_surp_pct = (
                round((rev_surp / abs(float(rev_est))) * 100.0, 2)
                if rev_surp is not None and rev_est not in (None, 0)
                else None
            )
            events.append(
                EarningsEvent(
                    ticker=symbol,
                    fiscal_date_ending=str(row.get("fiscalDateEnding") or row.get("date") or ""),
                    report_date=row.get("date"),
                    eps_actual=float(eps_act) if eps_act is not None else None,
                    eps_estimate=float(eps_est) if eps_est is not None else None,
                    eps_surprise=eps_surp,
                    eps_surprise_percent=eps_surp_pct,
                    revenue_actual=float(rev_act) if rev_act is not None else None,
                    revenue_estimate=float(rev_est) if rev_est is not None else None,
                    revenue_surprise=rev_surp,
                    revenue_surprise_percent=rev_surp_pct,
                    provenance=DataProvenance(
                        source="fmp_earnings",
                        as_of=now,
                        is_delayed=True,
                        feed_type="delayed",
                        currency="USD",
                    ),
                )
            )
        return events

    async def get_peers(self, ticker: str) -> list[PeerMetricRow]:
        symbol = ticker.upper().strip()

        async def _fetch() -> list[dict[str, Any]]:
            data = await self._request("stock-peers", {"symbol": symbol})
            return data if isinstance(data, list) else []

        rows = await single_flight.get_or_fetch(
            f"fmp:peers:{symbol}:v1", TTL_MARKET_SERIES_SECONDS, _fetch
        )
        now = datetime.now(UTC)
        peers: list[PeerMetricRow] = []
        for row in rows:
            peer_sym = str(row.get("symbol") or "").upper().strip()
            if not peer_sym:
                continue
            peers.append(
                PeerMetricRow(
                    ticker=peer_sym,
                    name=row.get("companyName"),
                    market_cap=float(row["mktCap"]) if row.get("mktCap") is not None else None,
                    price=float(row["price"]) if row.get("price") is not None else None,
                    provenance=DataProvenance(
                        source="fmp_stock_peers",
                        as_of=now,
                        is_delayed=True,
                        feed_type="delayed",
                        currency="USD",
                    ),
                )
            )
        return peers

    async def get_transcript(
        self,
        ticker: str,
        fiscal_year: int | None = None,
        fiscal_quarter: int | None = None,
    ) -> TranscriptDocument:
        symbol = ticker.upper().strip()
        params: dict[str, Any] = {"symbol": symbol}
        if fiscal_year is not None:
            params["year"] = fiscal_year
        if fiscal_quarter is not None:
            params["quarter"] = fiscal_quarter
        data = await self._request("earning-call-transcript", params)
        if not isinstance(data, list) or not data:
            raise ProviderUnavailableError(
                self.provider_id,
                f"No FMP transcript available for {symbol} ({fiscal_year} Q{fiscal_quarter}).",
            )
        item = data[0]
        return TranscriptDocument(
            ticker=symbol,
            fiscal_year=item.get("year") or fiscal_year,
            fiscal_quarter=item.get("quarter") or fiscal_quarter,
            report_date=item.get("date"),
            source_type="provider_transcript",
            source_url=None,
            content=str(item.get("content", "")),
            provenance=DataProvenance(
                source="fmp_transcript",
                as_of=datetime.now(UTC),
                is_delayed=False,
                feed_type="filing",
            ),
        )

    async def get_sector_performance(self) -> list[dict[str, Any]]:
        async def _fetch() -> list[dict[str, Any]]:
            data = await self._request("sector-performance")
            if not isinstance(data, list):
                raise ProviderUnavailableError(
                    self.provider_id,
                    "Unexpected sector-performance payload from FMP.",
                )
            return data

        return await single_flight.get_or_fetch(
            "fmp:sector-performance:v1", TTL_MARKET_SERIES_SECONDS, _fetch
        )

    async def get_market_movers(self) -> dict[str, list[dict[str, Any]]]:
        async def _fetch() -> dict[str, list[dict[str, Any]]]:
            gainers_raw, losers_raw = await asyncio.gather(
                self._request("stock_market/gainers"),
                self._request("stock_market/losers"),
            )
            gainers = gainers_raw if isinstance(gainers_raw, list) else []
            losers = losers_raw if isinstance(losers_raw, list) else []
            return {"gainers": gainers[:8], "losers": losers[:8]}

        return await single_flight.get_or_fetch(
            "fmp:market-movers:v1", TTL_MARKET_SERIES_SECONDS, _fetch
        )

    async def get_stock_news(self, limit: int = 10) -> list[dict[str, Any]]:
        async def _fetch() -> list[dict[str, Any]]:
            data = await self._request("stock_news", {"limit": limit})
            return data[:limit] if isinstance(data, list) else []

        return await single_flight.get_or_fetch(
            f"fmp:stock-news:{limit}:v1", TTL_QUOTE_SECONDS * 20, _fetch
        )

    async def get_earnings_calendar(self, limit: int = 30) -> list[dict[str, Any]]:
        async def _fetch() -> list[dict[str, Any]]:
            data = await self._request("earning_calendar")
            return data[:limit] if isinstance(data, list) else []

        return await single_flight.get_or_fetch(
            f"fmp:earnings-cal:{limit}:v1", TTL_MARKET_SERIES_SECONDS, _fetch
        )


