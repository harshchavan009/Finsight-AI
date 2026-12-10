import asyncio
from collections.abc import Awaitable, Callable
from typing import Any, TypeVar

from app.core.redis import cache_get_json, cache_set_json

T = TypeVar("T")

TTL_QUOTE_SECONDS = 15
TTL_MARKET_SERIES_SECONDS = 3600
TTL_FILINGS_SECONDS = 86400
TTL_TICKERS_INDEX_SECONDS = 86400


class SingleFlightCache:
    """Redis-backed cache with in-process single-flight request coalescing."""

    def __init__(self) -> None:
        self._in_flight: dict[str, asyncio.Task[Any]] = {}
        self._lock = asyncio.Lock()

    async def get_or_fetch(
        self,
        cache_key: str,
        ttl_seconds: int,
        fetcher: Callable[[], Awaitable[T]],
        *,
        bypass_cache: bool = False,
    ) -> T:
        if not bypass_cache:
            cached = await cache_get_json(cache_key)
            if cached is not None:
                return cached  # type: ignore[return-value]

        created_task = False
        async with self._lock:
            if not bypass_cache:
                cached = await cache_get_json(cache_key)
                if cached is not None:
                    return cached  # type: ignore[return-value]

            task = self._in_flight.get(cache_key)
            if task is None:
                task = asyncio.create_task(self._fetch_and_store(cache_key, ttl_seconds, fetcher))
                self._in_flight[cache_key] = task
                created_task = True

        try:
            return await task
        finally:
            if created_task:
                async with self._lock:
                    if self._in_flight.get(cache_key) is task:
                        self._in_flight.pop(cache_key, None)

    async def _fetch_and_store(
        self,
        cache_key: str,
        ttl_seconds: int,
        fetcher: Callable[[], Awaitable[T]],
    ) -> T:
        result = await fetcher()
        if result is not None:
            await cache_set_json(cache_key, result, ttl_seconds)
        return result


single_flight = SingleFlightCache()
