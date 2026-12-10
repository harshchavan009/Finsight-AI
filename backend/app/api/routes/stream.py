import asyncio
import json
from collections.abc import AsyncGenerator
from datetime import UTC, datetime

from fastapi import APIRouter, Query, Request
from fastapi.responses import StreamingResponse

from app.services.market_data import market_data_service

router = APIRouter(prefix="/stream", tags=["stream"])


@router.get("/quotes")
async def stream_quotes(
    request: Request,
    tickers: str = Query(..., min_length=1, max_length=256),
    interval_seconds: int = Query(default=15, ge=5, le=60),
) -> StreamingResponse:
    symbols = [t.strip().upper() for t in tickers.split(",") if t.strip()][:20]

    async def event_generator() -> AsyncGenerator[str, None]:
        while True:
            if await request.is_disconnected():
                break

            updates = []
            for sym in symbols:
                quote, notice = await market_data_service.get_quote_with_notice(sym)
                updates.append(
                    {
                        "ticker": sym,
                        "quote": quote.model_dump(mode="json") if quote else None,
                        "notice": notice.model_dump(mode="json") if notice else None,
                    }
                )

            payload = {
                "as_of": datetime.now(UTC).isoformat(),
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
