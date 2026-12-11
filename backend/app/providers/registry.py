import time
from datetime import UTC, datetime

import httpx
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.core.circuit_breaker import ProviderCircuitBreaker
from app.core.config import Settings, get_settings
from app.core.rate_limiter import AsyncTokenBucketRateLimiter
from app.db.models import ProviderCapabilityRecord
from app.db.session import AsyncSessionLocal
from app.providers.schemas import CapabilityState, EndpointCapability, ProviderStatus


class ProviderRegistry:
    """Central registry managing provider circuit breakers, rate limiters, and capability probing."""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()
        self.sec_limiter = AsyncTokenBucketRateLimiter(
            rate_per_second=self.settings.sec_edgar_rate_limit_rps,
            capacity=self.settings.sec_edgar_rate_limit_rps,
        )
        self.breakers: dict[str, ProviderCircuitBreaker] = {
            "sec_edgar": ProviderCircuitBreaker("sec_edgar", failure_threshold=3, recovery_timeout_seconds=60.0),
            "fmp": ProviderCircuitBreaker("fmp", failure_threshold=3, recovery_timeout_seconds=60.0),
            "alpha_vantage": ProviderCircuitBreaker("alpha_vantage", failure_threshold=3, recovery_timeout_seconds=60.0),
            "fred": ProviderCircuitBreaker("fred", failure_threshold=3, recovery_timeout_seconds=60.0),
            "llm": ProviderCircuitBreaker("llm", failure_threshold=3, recovery_timeout_seconds=60.0),
        }
        self._cached_statuses: list[ProviderStatus] = []

    async def probe_sec_edgar(self) -> ProviderStatus:
        now = datetime.now(UTC)
        breaker = self.breakers["sec_edgar"]
        capabilities: list[EndpointCapability] = []

        if not breaker.allow_request():
            return ProviderStatus(
                provider_id="sec_edgar",
                name="SEC EDGAR",
                category="filings",
                configured=True,
                key_hint=self.settings.sec_edgar_user_agent,
                circuit_state=breaker.state,
                rate_limit_rule=f"{self.settings.sec_edgar_rate_limit_rps:.0f} req/s (max 10 req/s SEC policy)",
                last_error=breaker.last_error,
                capabilities=[],
                checked_at=now,
            )

        headers = {
            "User-Agent": self.settings.sec_edgar_user_agent,
            "Accept-Encoding": "gzip, deflate",
        }
        probes = [
            ("company_tickers", "Ticker to CIK Index", "https://www.sec.gov/files/company_tickers.json"),
            ("submissions", "Company Submissions", "https://data.sec.gov/submissions/CIK0000320193.json"),
            (
                "companyfacts",
                "XBRL Company Facts",
                "https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json",
            ),
        ]

        last_err: str | None = None
        async with httpx.AsyncClient(timeout=10.0, headers=headers, follow_redirects=True) as client:
            for endpoint_id, label, url in probes:
                await self.sec_limiter.acquire()
                t0 = time.perf_counter()
                try:
                    # Use GET with Range or stream/HEAD where supported; SEC supports HEAD or lightweight GET
                    resp = await client.head(url)
                    if resp.status_code == 405:
                        resp = await client.get(url, headers={"Range": "bytes=0-1023"})
                    latency = round((time.perf_counter() - t0) * 1000, 1)
                    if resp.status_code in (200, 206):
                        breaker.record_success()
                        capabilities.append(
                            EndpointCapability(
                                endpoint=endpoint_id,
                                label=label,
                                status="available",
                                http_status=resp.status_code,
                                reason="SEC EDGAR endpoint reachable with configured User-Agent",
                                latency_ms=latency,
                                checked_at=datetime.now(UTC),
                            )
                        )
                    elif resp.status_code == 429:
                        last_err = f"Rate limited by SEC EDGAR (HTTP 429) on {endpoint_id}"
                        breaker.record_failure(last_err)
                        capabilities.append(
                            EndpointCapability(
                                endpoint=endpoint_id,
                                label=label,
                                status="rate_limited",
                                http_status=429,
                                reason=last_err,
                                latency_ms=latency,
                                checked_at=datetime.now(UTC),
                            )
                        )
                    else:
                        last_err = f"Unexpected HTTP {resp.status_code} on {endpoint_id}"
                        breaker.record_failure(last_err)
                        capabilities.append(
                            EndpointCapability(
                                endpoint=endpoint_id,
                                label=label,
                                status="unavailable",
                                http_status=resp.status_code,
                                reason=last_err,
                                latency_ms=latency,
                                checked_at=datetime.now(UTC),
                            )
                        )
                except Exception as exc:
                    latency = round((time.perf_counter() - t0) * 1000, 1)
                    last_err = f"Network error reaching SEC EDGAR: {exc}"
                    breaker.record_failure(last_err)
                    capabilities.append(
                        EndpointCapability(
                            endpoint=endpoint_id,
                            label=label,
                            status="error",
                            http_status=None,
                            reason=last_err,
                            latency_ms=latency,
                            checked_at=datetime.now(UTC),
                        )
                    )

        return ProviderStatus(
            provider_id="sec_edgar",
            name="SEC EDGAR",
            category="filings",
            configured=True,
            key_hint=f"User-Agent: {self.settings.sec_edgar_user_agent}",
            circuit_state=breaker.state,
            rate_limit_rule=f"{self.settings.sec_edgar_rate_limit_rps:.0f} req/s token bucket",
            last_error=last_err,
            capabilities=capabilities,
            checked_at=datetime.now(UTC),
        )

    async def probe_fmp(self) -> ProviderStatus:
        now = datetime.now(UTC)
        breaker = self.breakers["fmp"]
        endpoints = [
            ("quote", "Live / Delayed Quotes", f"{self.settings.fmp_base_url}/quote?symbol=AAPL"),
            ("profile", "Company Profile", f"{self.settings.fmp_base_url}/profile?symbol=AAPL"),
            (
                "income_statement",
                "Financial Statements",
                f"{self.settings.fmp_base_url}/income-statement?symbol=AAPL&limit=1",
            ),
            ("ratios", "Financial Ratios", f"{self.settings.fmp_base_url}/ratios?symbol=AAPL&limit=1"),
            (
                "earnings",
                "Earnings & Estimates",
                f"{self.settings.fmp_base_url}/earnings?symbol=AAPL&limit=1",
            ),
            ("peers", "Stock Peers", f"{self.settings.fmp_base_url}/stock-peers?symbol=AAPL"),
            (
                "transcript",
                "Earnings Call Transcripts",
                f"{self.settings.fmp_base_url}/earning-call-transcript?symbol=AAPL&year=2024&quarter=4",
            ),
        ]

        if not self.settings.has_fmp_key:
            capabilities = [
                EndpointCapability(
                    endpoint=ep_id,
                    label=label,
                    status="not_configured",
                    http_status=None,
                    reason="FMP_API_KEY is not configured in environment",
                    latency_ms=None,
                    checked_at=now,
                )
                for ep_id, label, _ in endpoints
            ]
            return ProviderStatus(
                provider_id="fmp",
                name="Financial Modeling Prep (FMP)",
                category="market_data",
                configured=False,
                key_hint="not_configured",
                circuit_state=breaker.state,
                rate_limit_rule="Plan-dependent (configure FMP_API_KEY)",
                last_error="FMP_API_KEY is missing; market quote and estimate endpoints are unavailable",
                capabilities=capabilities,
                checked_at=now,
            )

        capabilities = []
        last_err: str | None = None
        async with httpx.AsyncClient(timeout=10.0) as client:
            for ep_id, label, url in endpoints:
                t0 = time.perf_counter()
                try:
                    resp = await client.get(url, params={"apikey": self.settings.fmp_api_key})
                    latency = round((time.perf_counter() - t0) * 1000, 1)
                    status_val: CapabilityState
                    reason: str
                    if resp.status_code == 200:
                        payload = resp.json()
                        if isinstance(payload, dict) and payload.get("Error Message"):
                            status_val = "unavailable"
                            reason = str(payload["Error Message"])
                            last_err = reason
                        else:
                            status_val = "available"
                            reason = "Endpoint permitted on current FMP plan"
                            breaker.record_success()
                    elif resp.status_code in (401, 402, 403):
                        status_val = "unavailable"
                        reason = f"Endpoint restricted or unauthorized on current FMP plan (HTTP {resp.status_code})"
                        last_err = reason
                    elif resp.status_code == 429:
                        status_val = "rate_limited"
                        reason = "FMP rate limit reached (HTTP 429)"
                        last_err = reason
                        breaker.record_failure(reason)
                    else:
                        status_val = "error"
                        reason = f"FMP returned HTTP {resp.status_code}"
                        last_err = reason
                        breaker.record_failure(reason)

                    capabilities.append(
                        EndpointCapability(
                            endpoint=ep_id,
                            label=label,
                            status=status_val,
                            http_status=resp.status_code,
                            reason=reason,
                            latency_ms=latency,
                            checked_at=datetime.now(UTC),
                        )
                    )
                except Exception as exc:
                    latency = round((time.perf_counter() - t0) * 1000, 1)
                    reason = f"Network error probing FMP {ep_id}: {exc}"
                    last_err = reason
                    breaker.record_failure(reason)
                    capabilities.append(
                        EndpointCapability(
                            endpoint=ep_id,
                            label=label,
                            status="error",
                            http_status=None,
                            reason=reason,
                            latency_ms=latency,
                            checked_at=datetime.now(UTC),
                        )
                    )

        return ProviderStatus(
            provider_id="fmp",
            name="Financial Modeling Prep (FMP)",
            category="market_data",
            configured=True,
            key_hint=Settings.mask_secret(self.settings.fmp_api_key),
            circuit_state=breaker.state,
            rate_limit_rule="Enforced per plan with backoff + circuit breaker",
            last_error=last_err,
            capabilities=capabilities,
            checked_at=datetime.now(UTC),
        )

    async def probe_alpha_vantage(self) -> ProviderStatus:
        now = datetime.now(UTC)
        breaker = self.breakers["alpha_vantage"]
        configured = self.settings.has_alpha_vantage_key
        if not configured:
            return ProviderStatus(
                provider_id="alpha_vantage",
                name="Alpha Vantage (Optional)",
                category="market_data",
                configured=False,
                key_hint="not_configured",
                circuit_state=breaker.state,
                rate_limit_rule="5 req/min free tier (optional)",
                last_error="ALPHA_VANTAGE_API_KEY is not configured",
                capabilities=[
                    EndpointCapability(
                        endpoint="global_quote",
                        label="Global Quote & Time Series",
                        status="not_configured",
                        http_status=None,
                        reason="ALPHA_VANTAGE_API_KEY is not configured in environment",
                        latency_ms=None,
                        checked_at=now,
                    )
                ],
                checked_at=now,
            )

        t0 = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.get(
                    "https://www.alphavantage.co/query",
                    params={
                        "function": "GLOBAL_QUOTE",
                        "symbol": "AAPL",
                        "apikey": self.settings.alpha_vantage_api_key,
                    },
                )
            latency = round((time.perf_counter() - t0) * 1000, 1)
            data = resp.json()
            if "Note" in data or "Information" in data:
                msg = str(data.get("Note") or data.get("Information"))
                cap_status: CapabilityState = "rate_limited"
                last_err: str | None = msg
            elif data.get("Global Quote"):
                cap_status = "available"
                msg = "Alpha Vantage GLOBAL_QUOTE reachable"
                last_err = None
                breaker.record_success()
            else:
                cap_status = "error"
                msg = f"Unexpected Alpha Vantage response keys: {list(data.keys())}"
                last_err = msg
                breaker.record_failure(msg)
        except Exception as exc:
            latency = round((time.perf_counter() - t0) * 1000, 1)
            cap_status = "error"
            msg = f"Network error reaching Alpha Vantage: {exc}"
            last_err = msg
            breaker.record_failure(msg)

        return ProviderStatus(
            provider_id="alpha_vantage",
            name="Alpha Vantage (Optional)",
            category="market_data",
            configured=True,
            key_hint=Settings.mask_secret(self.settings.alpha_vantage_api_key),
            circuit_state=breaker.state,
            rate_limit_rule="5 req/min standard limit",
            last_error=last_err,
            capabilities=[
                EndpointCapability(
                    endpoint="global_quote",
                    label="Global Quote & Time Series",
                    status=cap_status,
                    http_status=200 if cap_status == "available" else None,
                    reason=msg,
                    latency_ms=latency,
                    checked_at=datetime.now(UTC),
                )
            ],
            checked_at=datetime.now(UTC),
        )

    async def probe_fred(self) -> ProviderStatus:
        now = datetime.now(UTC)
        breaker = self.breakers["fred"]
        configured = self.settings.has_fred_key

        if not configured:
            return ProviderStatus(
                provider_id="fred",
                name="Federal Reserve Economic Data (FRED)",
                category="market_data",
                configured=False,
                key_hint="not_configured",
                circuit_state=breaker.state,
                rate_limit_rule="120 req/min FRED API limit",
                last_error="FRED_API_KEY environment variable is not configured",
                capabilities=[
                    EndpointCapability(
                        endpoint="series_observations",
                        label="Macro Economic Series & Calendar",
                        status="not_configured",
                        http_status=None,
                        reason="Missing FRED_API_KEY in environment",
                        latency_ms=None,
                        checked_at=now,
                    )
                ],
                checked_at=now,
            )

        t0 = time.perf_counter()
        cap_status: CapabilityState = "unavailable"
        http_code: int | None = None
        last_err: str | None = None
        msg = "FRED probe started"

        if breaker.allow_request():
            try:
                async with httpx.AsyncClient(timeout=10.0) as client:
                    resp = await client.get(
                        f"{self.settings.fred_base_url.rstrip('/')}/series/observations",
                        params={
                            "series_id": "FEDFUNDS",
                            "limit": 1,
                            "api_key": self.settings.fred_api_key.strip(),
                            "file_type": "json",
                        },
                    )
                http_code = resp.status_code
                if resp.status_code == 200:
                    cap_status = "available"
                    msg = "FRED macro series and calendar reachable"
                    breaker.record_success()
                elif resp.status_code == 429:
                    cap_status = "rate_limited"
                    msg = "FRED HTTP 429 rate limit reached"
                    last_err = msg
                    breaker.record_failure(msg)
                else:
                    cap_status = "unavailable"
                    msg = f"FRED returned HTTP {resp.status_code}"
                    last_err = msg
                    breaker.record_failure(msg)
            except Exception as exc:
                cap_status = "error"
                msg = f"Network error reaching FRED: {exc}"
                last_err = msg
                breaker.record_failure(msg)
        else:
            msg = breaker.last_error or "FRED circuit breaker open"
            last_err = msg

        latency = round((time.perf_counter() - t0) * 1000, 1)
        return ProviderStatus(
            provider_id="fred",
            name="Federal Reserve Economic Data (FRED)",
            category="market_data",
            configured=True,
            key_hint=Settings.mask_secret(self.settings.fred_api_key),
            circuit_state=breaker.state,
            rate_limit_rule="120 req/min FRED API limit",
            last_error=last_err,
            capabilities=[
                EndpointCapability(
                    endpoint="series_observations",
                    label="Macro Economic Series & Calendar",
                    status=cap_status,
                    http_status=http_code,
                    reason=msg,
                    latency_ms=latency,
                    checked_at=datetime.now(UTC),
                )
            ],
            checked_at=datetime.now(UTC),
        )

    async def probe_llm(self) -> ProviderStatus:
        now = datetime.now(UTC)
        provider = self.settings.llm_provider
        key_map = {
            "gemini": self.settings.gemini_api_key,
            "openai": self.settings.openai_api_key,
            "anthropic": self.settings.anthropic_api_key,
        }
        raw_key = key_map[provider]
        configured = bool(raw_key.strip())
        status_val: CapabilityState = "available" if configured else "not_configured"
        reason = (
            f"Active LLM provider '{provider}' has an API key configured (invoked in Phases 6 to 8)"
            if configured
            else f"API key for selected LLM_PROVIDER='{provider}' is not configured"
        )
        return ProviderStatus(
            provider_id="llm",
            name=f"LLM Provider ({provider})",
            category="llm",
            configured=configured,
            key_hint=Settings.mask_secret(raw_key),
            circuit_state=self.breakers["llm"].state,
            rate_limit_rule="Protected by API route & token rate limits",
            last_error=None if configured else reason,
            capabilities=[
                EndpointCapability(
                    endpoint="chat_completion",
                    label="Interpretation & Synthesis",
                    status=status_val,
                    http_status=None,
                    reason=reason,
                    latency_ms=None,
                    checked_at=now,
                )
            ],
            checked_at=now,
        )

    async def probe_all(self, persist: bool = True) -> list[ProviderStatus]:
        statuses = [
            await self.probe_sec_edgar(),
            await self.probe_fmp(),
            await self.probe_alpha_vantage(),
            await self.probe_fred(),
            await self.probe_llm(),
        ]
        self._cached_statuses = statuses
        if persist:
            await self._persist_statuses(statuses)
        return statuses

    async def _persist_statuses(self, statuses: list[ProviderStatus]) -> None:
        try:
            async with AsyncSessionLocal() as session:
                for st in statuses:
                    stmt = pg_insert(ProviderCapabilityRecord).values(
                        provider_id=st.provider_id,
                        display_name=st.name,
                        configured=st.configured,
                        circuit_state=st.circuit_state,
                        capabilities_json={"capabilities": [c.model_dump(mode="json") for c in st.capabilities]},
                        last_error=st.last_error,
                        checked_at=st.checked_at,
                    )
                    stmt = stmt.on_conflict_do_update(
                        index_elements=["provider_id"],
                        set_={
                            "display_name": stmt.excluded.display_name,
                            "configured": stmt.excluded.configured,
                            "circuit_state": stmt.excluded.circuit_state,
                            "capabilities_json": stmt.excluded.capabilities_json,
                            "last_error": stmt.excluded.last_error,
                            "checked_at": stmt.excluded.checked_at,
                        },
                    )
                    await session.execute(stmt)
                await session.commit()
        except Exception:
            # Never crash startup or probe if DB is unavailable; health endpoint reports DB status explicitly
            return

    async def get_statuses(self) -> list[ProviderStatus]:
        if not self._cached_statuses:
            return await self.probe_all(persist=True)
        return self._cached_statuses


provider_registry = ProviderRegistry()
