import asyncio
import contextlib
from datetime import UTC, datetime

from app.core.cache_utils import TTL_QUOTE_SECONDS
from app.core.redis import cache_get_json, cache_set_json
from app.providers.schemas import NormalizedQuote
from app.services.market_data import ProviderNotice, market_data_service


class QuotePollerService:
    """Shared Redis-backed quote poller with backoff and per-provider circuit awareness."""

    def __init__(self, poll_interval_seconds: int = 15) -> None:
        self.poll_interval_seconds = poll_interval_seconds
        self._tracked: set[str] = set()
        self._task: asyncio.Task[None] | None = None
        self._stop_event = asyncio.Event()

    def register_tickers(self, tickers: list[str]) -> None:
        for sym in tickers:
            cleaned = sym.strip().upper()
            if cleaned:
                self._tracked.add(cleaned)

    async def get_latest_quote_frame(
        self, ticker: str
    ) -> tuple[NormalizedQuote | None, ProviderNotice | None]:
        symbol = ticker.strip().upper()
        self._tracked.add(symbol)
        cache_key = f"quote:poller:{symbol}"
        cached = await cache_get_json(cache_key)
        if isinstance(cached, dict) and "as_of" in cached:
            q_raw = cached.get("quote")
            n_raw = cached.get("notice")
            return (
                NormalizedQuote.model_validate(q_raw) if q_raw else None,
                ProviderNotice.model_validate(n_raw) if n_raw else None,
            )

        quote, notice = await market_data_service.get_quote_with_notice(symbol)
        await cache_set_json(
            cache_key,
            {
                "as_of": datetime.now(UTC).isoformat(),
                "quote": quote.model_dump(mode="json") if quote else None,
                "notice": notice.model_dump(mode="json") if notice else None,
            },
            TTL_QUOTE_SECONDS,
        )
        return quote, notice

    async def _poll_loop(self) -> None:
        while not self._stop_event.is_set():
            settings = market_data_service.fmp.settings
            if (settings.has_fmp_key or settings.has_alpha_vantage_key) and self._tracked:
                for sym in list(self._tracked)[:20]:
                    if self._stop_event.is_set():
                        break
                    try:
                        quote, notice = await market_data_service.get_quote_with_notice(sym)
                        await cache_set_json(
                            f"quote:poller:{sym}",
                            {
                                "as_of": datetime.now(UTC).isoformat(),
                                "quote": quote.model_dump(mode="json") if quote else None,
                                "notice": notice.model_dump(mode="json") if notice else None,
                            },
                            TTL_QUOTE_SECONDS,
                        )
                    except Exception:
                        # Circuit breaker handles failures safely inside get_quote_with_notice
                        pass
            try:
                await asyncio.wait_for(
                    self._stop_event.wait(), timeout=float(self.poll_interval_seconds)
                )
            except TimeoutError:
                continue

    def start(self) -> None:
        if self._task is None or self._task.done():
            self._stop_event.clear()
            self._task = asyncio.create_task(self._poll_loop())

    async def stop(self) -> None:
        self._stop_event.set()
        if self._task is not None and not self._task.done():
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task


quote_poller = QuotePollerService()
