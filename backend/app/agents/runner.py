import asyncio
import json
from collections.abc import AsyncGenerator
from datetime import UTC, datetime
from typing import Any

from pydantic import BaseModel
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.graph import (
    analyst_graph,
    new_run_id,
    register_emitter,
    resume_graph,
    unregister_emitter,
)
from app.db.models import AgentRun, AgentRunEvent
from app.db.session import AsyncSessionLocal


class AgentRunEventDTO(BaseModel):
    seq: int
    event_type: str
    node_name: str
    payload: dict[str, Any]
    created_at: datetime


class AgentRunSummaryDTO(BaseModel):
    run_id: str
    ticker: str
    status: str
    require_human_review: bool
    current_node: str | None = None
    created_at: datetime
    updated_at: datetime
    completed_at: datetime | None = None


class AgentRunDetailDTO(AgentRunSummaryDTO):
    reviewer_notes: str | None = None
    error_message: str | None = None
    completed_nodes: list[str] = []
    sources: list[dict[str, Any]] = []
    tool_calls: list[dict[str, Any]] = []
    verified_report: dict[str, Any] | None = None
    events: list[AgentRunEventDTO] = []


# In-process pub/sub subscribers per run_id for real-time SSE delivery
_RUN_SUBSCRIBERS: dict[str, list[asyncio.Queue[dict[str, Any] | None]]] = {}
_RUN_SEQ_COUNTERS: dict[str, int] = {}
_BACKGROUND_TASKS: set[asyncio.Task[Any]] = set()


def _publish(run_id: str, msg: dict[str, Any] | None) -> None:
    for q in _RUN_SUBSCRIBERS.get(run_id, []):
        q.put_nowait(msg)


async def _record_and_broadcast(
    run_id: str, event_type: str, node_name: str, payload: dict[str, Any]
) -> None:
    seq = _RUN_SEQ_COUNTERS.get(run_id, 0) + 1
    _RUN_SEQ_COUNTERS[run_id] = seq
    now = datetime.now(UTC)

    async with AsyncSessionLocal() as db:
        db.add(
            AgentRunEvent(
                run_id=run_id,
                seq=seq,
                event_type=event_type,
                node_name=node_name,
                payload_json=payload,
            )
        )
        run_row = (await db.execute(select(AgentRun).where(AgentRun.id == run_id))).scalar_one_or_none()
        if run_row is not None:
            run_row.current_node = node_name
        await db.commit()

    _publish(
        run_id,
        {
            "seq": seq,
            "event_type": event_type,
            "node_name": node_name,
            "payload": payload,
            "created_at": now.isoformat(),
        },
    )


def _extract_verified_report(final_state: dict[str, Any]) -> dict[str, Any] | None:
    if not final_state.get("verified_sections"):
        return None
    return {
        "ticker": final_state.get("ticker"),
        "profile": final_state.get("profile"),
        "metrics_bundle": final_state.get("metrics_bundle"),
        "sections": final_state.get("verified_sections", []),
        "verification_audit": final_state.get("verification_audit"),
        "sources": final_state.get("sources", []),
        "generated_at": datetime.now(UTC).isoformat(),
    }


async def _execute_graph_background(
    run_id: str, initial_state: dict[str, Any], *, is_resume: bool = False
) -> None:
    async def emitter(ev_type: str, node: str, payload: dict[str, Any]) -> None:
        await _record_and_broadcast(run_id, ev_type, node, payload)

    register_emitter(run_id, emitter)
    try:
        graph = resume_graph if is_resume else analyst_graph
        final_state = await graph.ainvoke(initial_state)

        async with AsyncSessionLocal() as db:
            run_row = (await db.execute(select(AgentRun).where(AgentRun.id == run_id))).scalar_one()
            run_row.state_json = final_state
            if final_state.get("paused_for_review"):
                run_row.status = "paused_for_review"
                run_row.current_node = "human_review_gate"
            else:
                run_row.status = "completed"
                run_row.current_node = "verification"
                run_row.completed_at = datetime.now(UTC)
                run_row.verified_report_json = _extract_verified_report(final_state)
            await db.commit()

        if not final_state.get("paused_for_review"):
            await _record_and_broadcast(
                run_id,
                "run_completed",
                "verification",
                {
                    "status": "completed",
                    "passed": (final_state.get("verification_audit") or {}).get("passed", False),
                },
            )
    except Exception as exc:
        async with AsyncSessionLocal() as db:
            run_row = (
                await db.execute(select(AgentRun).where(AgentRun.id == run_id))
            ).scalar_one_or_none()
            if run_row is not None:
                run_row.status = "failed"
                run_row.error_message = str(exc)
                await db.commit()
        await _record_and_broadcast(
            run_id, "run_failed", "orchestrator", {"error": str(exc)}
        )
    finally:
        unregister_emitter(run_id)
        _publish(run_id, None)


async def start_agent_run(
    ticker: str,
    require_human_review: bool,
    db: AsyncSession,
) -> AgentRunSummaryDTO:
    run_id = new_run_id()
    sym = ticker.upper().strip()
    initial_state: dict[str, Any] = {
        "run_id": run_id,
        "ticker": sym,
        "require_human_review": require_human_review,
        "approved_by_human": False,
        "sources": [],
        "tool_calls": [],
        "completed_nodes": [],
        "errors": [],
    }
    row = AgentRun(
        id=run_id,
        ticker=sym,
        status="running",
        require_human_review=require_human_review,
        current_node="orchestrator",
        state_json=initial_state,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)

    _RUN_SEQ_COUNTERS[run_id] = 0
    task = asyncio.create_task(_execute_graph_background(run_id, initial_state, is_resume=False))
    _BACKGROUND_TASKS.add(task)
    task.add_done_callback(_BACKGROUND_TASKS.discard)

    return AgentRunSummaryDTO(
        run_id=row.id,
        ticker=row.ticker,
        status=row.status,
        require_human_review=row.require_human_review,
        current_node=row.current_node,
        created_at=row.created_at,
        updated_at=row.updated_at,
        completed_at=row.completed_at,
    )


async def resume_agent_run(
    run_id: str, reviewer_notes: str | None, db: AsyncSession
) -> AgentRunSummaryDTO:
    row = (await db.execute(select(AgentRun).where(AgentRun.id == run_id))).scalar_one_or_none()
    if row is None:
        raise ValueError(f"Run {run_id} not found")
    if row.status != "paused_for_review":
        raise ValueError(f"Run {run_id} is '{row.status}', not paused_for_review")

    saved_state = dict(row.state_json or {})
    saved_state["approved_by_human"] = True
    saved_state["paused_for_review"] = False
    saved_state["reviewer_notes"] = reviewer_notes

    row.status = "running"
    row.reviewer_notes = reviewer_notes
    row.state_json = saved_state
    await db.commit()
    await db.refresh(row)

    # Restore sequence counter from existing events
    events = (
        await db.execute(
            select(AgentRunEvent.seq)
            .where(AgentRunEvent.run_id == run_id)
            .order_by(desc(AgentRunEvent.seq))
            .limit(1)
        )
    ).scalar_one_or_none()
    _RUN_SEQ_COUNTERS[run_id] = int(events or 0)

    task = asyncio.create_task(_execute_graph_background(run_id, saved_state, is_resume=True))
    _BACKGROUND_TASKS.add(task)
    task.add_done_callback(_BACKGROUND_TASKS.discard)

    return AgentRunSummaryDTO(
        run_id=row.id,
        ticker=row.ticker,
        status=row.status,
        require_human_review=row.require_human_review,
        current_node=row.current_node,
        created_at=row.created_at,
        updated_at=row.updated_at,
        completed_at=row.completed_at,
    )


async def replay_agent_run(source_run_id: str, db: AsyncSession) -> AgentRunSummaryDTO:
    """Replay synthesis + verification deterministically from a persisted run checkpoint."""
    src_row = (
        await db.execute(select(AgentRun).where(AgentRun.id == source_run_id))
    ).scalar_one_or_none()
    if src_row is None:
        raise ValueError(f"Source run {source_run_id} not found")

    new_id = new_run_id()
    saved_state = dict(src_row.state_json or {})
    saved_state["run_id"] = new_id
    saved_state["approved_by_human"] = True
    saved_state["paused_for_review"] = False
    saved_state["completed_nodes"] = ["orchestrator", "financial_data", "filings_research", "earnings_analyst", "transcript_analyst", "competitor", "risk_analyst"]

    row = AgentRun(
        id=new_id,
        ticker=src_row.ticker,
        status="running",
        require_human_review=False,
        current_node="report_synthesis",
        reviewer_notes=f"Replayed from {source_run_id}",
        state_json=saved_state,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)

    _RUN_SEQ_COUNTERS[new_id] = 0
    task = asyncio.create_task(_execute_graph_background(new_id, saved_state, is_resume=True))
    _BACKGROUND_TASKS.add(task)
    task.add_done_callback(_BACKGROUND_TASKS.discard)

    return AgentRunSummaryDTO(
        run_id=row.id,
        ticker=row.ticker,
        status=row.status,
        require_human_review=row.require_human_review,
        current_node=row.current_node,
        created_at=row.created_at,
        updated_at=row.updated_at,
        completed_at=row.completed_at,
    )


async def get_run_detail(run_id: str, db: AsyncSession) -> AgentRunDetailDTO | None:
    row = (await db.execute(select(AgentRun).where(AgentRun.id == run_id))).scalar_one_or_none()
    if row is None:
        return None
    events = (
        await db.execute(
            select(AgentRunEvent)
            .where(AgentRunEvent.run_id == run_id)
            .order_by(AgentRunEvent.seq.asc())
        )
    ).scalars().all()
    state = row.state_json or {}
    return AgentRunDetailDTO(
        run_id=row.id,
        ticker=row.ticker,
        status=row.status,
        require_human_review=row.require_human_review,
        current_node=row.current_node,
        reviewer_notes=row.reviewer_notes,
        error_message=row.error_message,
        completed_nodes=state.get("completed_nodes", []),
        sources=state.get("sources", []),
        tool_calls=state.get("tool_calls", []),
        verified_report=row.verified_report_json,
        created_at=row.created_at,
        updated_at=row.updated_at,
        completed_at=row.completed_at,
        events=[
            AgentRunEventDTO(
                seq=e.seq,
                event_type=e.event_type,
                node_name=e.node_name,
                payload=e.payload_json,
                created_at=e.created_at,
            )
            for e in events
        ],
    )


async def list_company_runs(ticker: str, db: AsyncSession) -> list[AgentRunSummaryDTO]:
    sym = ticker.upper().strip()
    rows = (
        await db.execute(
            select(AgentRun)
            .where(AgentRun.ticker == sym)
            .order_by(desc(AgentRun.created_at))
            .limit(20)
        )
    ).scalars().all()
    return [
        AgentRunSummaryDTO(
            run_id=r.id,
            ticker=r.ticker,
            status=r.status,
            require_human_review=r.require_human_review,
            current_node=r.current_node,
            created_at=r.created_at,
            updated_at=r.updated_at,
            completed_at=r.completed_at,
        )
        for r in rows
    ]


async def list_all_runs(db: AsyncSession, limit: int = 30) -> list[AgentRunSummaryDTO]:
    rows = (
        await db.execute(
            select(AgentRun).order_by(desc(AgentRun.created_at)).limit(limit)
        )
    ).scalars().all()
    return [
        AgentRunSummaryDTO(
            run_id=r.id,
            ticker=r.ticker,
            status=r.status,
            require_human_review=r.require_human_review,
            current_node=r.current_node,
            created_at=r.created_at,
            updated_at=r.updated_at,
            completed_at=r.completed_at,
        )
        for r in rows
    ]


async def stream_run_events(run_id: str) -> AsyncGenerator[str, None]:
    queue: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()
    _RUN_SUBSCRIBERS.setdefault(run_id, []).append(queue)
    try:
        last_seq = 0
        async with AsyncSessionLocal() as db:
            run_row = (
                await db.execute(select(AgentRun).where(AgentRun.id == run_id))
            ).scalar_one_or_none()
            if run_row is None:
                yield f"event: error\ndata: {json.dumps({'message': 'Run not found'})}\n\n"
                return
            history = (
                await db.execute(
                    select(AgentRunEvent)
                    .where(AgentRunEvent.run_id == run_id)
                    .order_by(AgentRunEvent.seq.asc())
                )
            ).scalars().all()
            for ev in history:
                last_seq = ev.seq
                payload = {
                    "seq": ev.seq,
                    "event_type": ev.event_type,
                    "node_name": ev.node_name,
                    "payload": ev.payload_json,
                    "created_at": ev.created_at.isoformat(),
                }
                yield f"event: agent_event\ndata: {json.dumps(payload)}\n\n"

            if run_row.status in ("completed", "failed", "paused_for_review"):
                yield f"event: status\ndata: {json.dumps({'status': run_row.status})}\n\n"
                return

        while True:
            msg = await queue.get()
            if msg is None:
                async with AsyncSessionLocal() as db:
                    r = (
                        await db.execute(select(AgentRun).where(AgentRun.id == run_id))
                    ).scalar_one_or_none()
                    final_st = r.status if r else "completed"
                yield f"event: status\ndata: {json.dumps({'status': final_st})}\n\n"
                break
            if int(msg.get("seq", 0)) <= last_seq:
                continue
            last_seq = int(msg["seq"])
            yield f"event: agent_event\ndata: {json.dumps(msg)}\n\n"
    finally:
        subs = _RUN_SUBSCRIBERS.get(run_id, [])
        if queue in subs:
            subs.remove(queue)
        if not subs:
            _RUN_SUBSCRIBERS.pop(run_id, None)
