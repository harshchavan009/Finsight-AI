import asyncio
import json
from collections.abc import AsyncGenerator
from datetime import UTC, datetime

from fastapi import APIRouter, Query, Request
from fastapi.responses import StreamingResponse

from app.core.config import get_settings
from app.services.quote_poller import quote_poller

router = APIRouter(prefix="/stream", tags=["stream"])


@router.get("/quotes")
async def stream_quotes(
    request: Request,
    tickers: str | None = Query(default=None, max_length=256),
    interval_seconds: int = Query(default=15, ge=5, le=60),
) -> StreamingResponse:
    symbols = [t.strip().upper() for t in (tickers or "").split(",") if t.strip()][:20]
    if symbols:
        quote_poller.register_tickers(symbols)
    settings = get_settings()
    quote_provider_configured = settings.has_fmp_key or settings.has_alpha_vantage_key

    async def event_generator() -> AsyncGenerator[str, None]:
        while True:
            if await request.is_disconnected():
                break

            updates = []
            for sym in symbols:
                quote, notice = await quote_poller.get_latest_quote_frame(sym)
                updates.append(
                    {
                        "ticker": sym,
                        "quote": quote.model_dump(mode="json") if quote else None,
                        "notice": notice.model_dump(mode="json") if notice else None,
                    }
                )

            payload = {
                "as_of": datetime.now(UTC).isoformat(),
                "quote_provider_configured": quote_provider_configured,
                "updates": updates,
            }
            yield f"event: quotes\ndata: {json.dumps(payload)}\n\n"

            for _ in range(interval_seconds):
                if await request.is_disconnected():
                    return
                await asyncio.sleep(1)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
