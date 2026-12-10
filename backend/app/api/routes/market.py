from datetime import UTC, datetime, time
from zoneinfo import ZoneInfo

from fastapi import APIRouter
from pydantic import BaseModel

router = APIRouter(prefix="/market", tags=["market"])

ET_TZ = ZoneInfo("America/New_York")


class MarketStatusResponse(BaseModel):
    market: str
    session: str
    is_open: bool
    eastern_time: str
    as_of: datetime
    source: str


def compute_us_market_status(now_utc: datetime | None = None) -> MarketStatusResponse:
    now = now_utc or datetime.now(UTC)
    et_now = now.astimezone(ET_TZ)
    weekday = et_now.weekday()  # 0=Mon, 6=Sun
    t = et_now.time()

    if weekday >= 5:
        session = "CLOSED"
        is_open = False
    elif time(4, 0) <= t < time(9, 30):
        session = "PRE_MARKET"
        is_open = False
    elif time(9, 30) <= t < time(16, 0):
        session = "OPEN"
        is_open = True
    elif time(16, 0) <= t < time(20, 0):
        session = "AFTER_HOURS"
        is_open = False
    else:
        session = "CLOSED"
        is_open = False

    return MarketStatusResponse(
        market="US Equities (NYSE/NASDAQ)",
        session=session,
        is_open=is_open,
        eastern_time=et_now.strftime("%Y-%m-%d %H:%M:%S %Z"),
        as_of=now,
        source="system_clock_et",
    )


@router.get("/status", response_model=MarketStatusResponse)
async def get_market_status() -> MarketStatusResponse:
    return compute_us_market_status()
