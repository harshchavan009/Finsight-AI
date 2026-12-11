from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.runner import (
    AgentRunDetailDTO,
    AgentRunSummaryDTO,
    get_run_detail,
    list_all_runs,
    list_company_runs,
    replay_agent_run,
    resume_agent_run,
    start_agent_run,
    stream_run_events,
)
from app.db.session import get_db
from app.providers.base import ProviderError, TickerNotFoundError
from app.services.market_data import market_data_service

router = APIRouter(tags=["agents"])


class StartAgentRunRequest(BaseModel):
    require_human_review: bool = False


class ResumeAgentRunRequest(BaseModel):
    reviewer_notes: str | None = Field(default=None, max_length=2000)


@router.post("/companies/{ticker}/agents/run", response_model=AgentRunSummaryDTO, status_code=201)
async def create_agent_run(
    ticker: str,
    payload: StartAgentRunRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AgentRunSummaryDTO:
    try:
        resolved, _, _ = await market_data_service.sec.resolve_cik(ticker, db=db)
    except TickerNotFoundError as exc:
        raise HTTPException(
            status_code=404, detail={"provider": exc.provider, "message": exc.message}
        ) from exc
    except ProviderError as exc:
        raise HTTPException(
            status_code=503, detail={"provider": exc.provider, "message": exc.message}
        ) from exc

    return await start_agent_run(resolved, payload.require_human_review, db)


@router.get("/companies/{ticker}/agents/runs", response_model=list[AgentRunSummaryDTO])
async def get_company_agent_runs(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[AgentRunSummaryDTO]:
    return await list_company_runs(ticker, db)


@router.get("/agents/runs", response_model=list[AgentRunSummaryDTO])
async def get_all_agent_runs(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[AgentRunSummaryDTO]:
    return await list_all_runs(db)


@router.get("/agents/runs/{run_id}", response_model=AgentRunDetailDTO)
async def get_agent_run(
    run_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AgentRunDetailDTO:
    detail = await get_run_detail(run_id, db)
    if detail is None:
        raise HTTPException(status_code=404, detail=f"Agent run '{run_id}' not found")
    return detail


@router.get("/agents/runs/{run_id}/stream")
async def stream_agent_run(run_id: str) -> StreamingResponse:
    return StreamingResponse(
        stream_run_events(run_id),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/agents/runs/{run_id}/resume", response_model=AgentRunSummaryDTO)
async def resume_run(
    run_id: str,
    payload: ResumeAgentRunRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AgentRunSummaryDTO:
    try:
        return await resume_agent_run(run_id, payload.reviewer_notes, db)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/agents/runs/{run_id}/replay", response_model=AgentRunSummaryDTO, status_code=201)
async def replay_run(
    run_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AgentRunSummaryDTO:
    try:
        return await replay_agent_run(run_id, db)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
