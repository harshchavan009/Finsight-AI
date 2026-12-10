import json
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Any

from langgraph.graph import END, START, StateGraph

from app.agents.state import (
    AnalystState,
    MetricClaimRef,
    ReportClaim,
    ReportSection,
    SourceRef,
    VerificationAudit,
    VerificationAuditEntry,
)
from app.core.config import get_settings
from app.db.session import AsyncSessionLocal
from app.metrics.service import compute_company_metrics
from app.providers.schemas import FinancialStatement, NormalizedQuote
from app.rag.llm_factory import get_chat_model, sanitize_untrusted_text
from app.rag.qa_service import (
    answer_company_question,
    ingest_company_filings,
    list_ingested_documents,
)
from app.services.analysis import (
    analyze_transcript_or_release,
    build_earnings_intelligence,
    build_peer_comparison,
)
from app.services.market_data import market_data_service

EmitterFn = Callable[[str, str, dict[str, Any]], Awaitable[None]]

# Per-run event emitter registry (run_id -> async emitter)
_RUN_EMITTERS: dict[str, EmitterFn] = {}


def register_emitter(run_id: str, emitter: EmitterFn) -> None:
    _RUN_EMITTERS[run_id] = emitter


def unregister_emitter(run_id: str) -> None:
    _RUN_EMITTERS.pop(run_id, None)


async def _emit(state: AnalystState, event_type: str, node_name: str, payload: dict[str, Any]) -> None:
    run_id = state.get("run_id", "")
    fn = _RUN_EMITTERS.get(run_id)
    if fn is not None:
        await fn(event_type, node_name, payload)


async def orchestrator_node(state: AnalystState) -> dict[str, Any]:
    ticker = state["ticker"].upper().strip()
    await _emit(state, "node_started", "orchestrator", {"ticker": ticker})
    await _emit(
        state,
        "tool_call",
        "orchestrator",
        {"tool": "sec_edgar.resolve_cik", "args": {"ticker": ticker}},
    )
    async with AsyncSessionLocal() as db:
        profile = await market_data_service.sec.get_company_profile(ticker, db=db)

    src = {
        "label": f"SEC EDGAR Submissions ({profile.cik})",
        "url": f"https://www.sec.gov/edgar/browse/?CIK={profile.cik}",
        "filing_type": "SUBMISSIONS",
        "as_of": profile.provenance.as_of.isoformat(),
    }
    await _emit(state, "source_discovered", "orchestrator", src)
    await _emit(
        state,
        "node_completed",
        "orchestrator",
        {"name": profile.name, "cik": profile.cik},
    )
    return {
        "ticker": profile.ticker,
        "profile": profile.model_dump(mode="json"),
        "sources": [src],
        "tool_calls": [{"node": "orchestrator", "tool": "sec_edgar.get_company_profile"}],
        "completed_nodes": ["orchestrator"],
    }


async def financial_data_node(state: AnalystState) -> dict[str, Any]:
    """Deterministic node: fetches XBRL statements + quote and runs pure Python metrics."""
    ticker = state["ticker"]
    await _emit(state, "node_started", "financial_data", {"ticker": ticker})
    await _emit(
        state,
        "tool_call",
        "financial_data",
        {"tool": "metrics.compute_company_metrics", "args": {"ticker": ticker, "period": "annual"}},
    )
    async with AsyncSessionLocal() as db:
        inc = await market_data_service.sec.get_financial_statements(
            ticker, "income_statement", "annual", db=db
        )
        bal = await market_data_service.sec.get_financial_statements(
            ticker, "balance_sheet", "annual", db=db
        )
        cf = await market_data_service.sec.get_financial_statements(
            ticker, "cash_flow", "annual", db=db
        )
    quote, quote_notice = await market_data_service.get_quote_with_notice(ticker)
    bundle = compute_company_metrics(
        ticker=ticker,
        period_type="annual",
        income_statements=inc,
        balance_sheets=bal,
        cashflow_statements=cf,
        quote=quote,
    )

    src = {
        "label": f"SEC EDGAR XBRL CompanyFacts ({bundle.fiscal_period or 'Annual'})",
        "url": f"https://www.sec.gov/edgar/browse/?CIK={state.get('profile', {}).get('cik', '')}",
        "filing_type": "XBRL",
        "as_of": bundle.as_of.isoformat(),
    }
    await _emit(state, "source_discovered", "financial_data", src)
    await _emit(
        state,
        "node_completed",
        "financial_data",
        {
            "metrics_ok": sum(1 for m in bundle.metrics if m.status == "ok"),
            "metrics_total": len(bundle.metrics),
        },
    )
    return {
        "annual_income": [s.model_dump(mode="json") for s in inc[:4]],
        "annual_balance": [s.model_dump(mode="json") for s in bal[:4]],
        "annual_cashflow": [s.model_dump(mode="json") for s in cf[:4]],
        "quote": quote.model_dump(mode="json") if quote else None,
        "quote_notice": quote_notice.model_dump(mode="json") if quote_notice else None,
        "metrics_bundle": bundle.model_dump(mode="json"),
        "sources": [src],
        "tool_calls": [{"node": "financial_data", "tool": "compute_company_metrics"}],
        "completed_nodes": ["financial_data"],
    }


async def filings_research_node(state: AnalystState) -> dict[str, Any]:
    ticker = state["ticker"]
    await _emit(state, "node_started", "filings_research", {"ticker": ticker})
    async with AsyncSessionLocal() as db:
        docs = await list_ingested_documents(ticker, db)
        if not docs:
            await _emit(
                state,
                "tool_call",
                "filings_research",
                {"tool": "rag.ingest_company_filings", "args": {"ticker": ticker, "limit": 2}},
            )
            await ingest_company_filings(ticker, db, limit_filings=2)

        await _emit(
            state,
            "tool_call",
            "filings_research",
            {"tool": "rag.answer_company_question", "args": {"topic": "MD&A revenue & margin drivers"}},
        )
        mda_ans = await answer_company_question(
            ticker,
            "What drove revenue performance, operating margins, and segment results in the latest MD&A?",
            db,
        )

    srcs = [
        {
            "label": f"{c.filing_type} {c.section_name} ({c.accession_number})",
            "url": c.sec_url,
            "filing_type": c.filing_type,
            "accession_number": c.accession_number,
            "as_of": mda_ans.as_of.isoformat(),
        }
        for c in mda_ans.citations
    ]
    for s in srcs[:3]:
        await _emit(state, "source_discovered", "filings_research", s)

    await _emit(
        state,
        "node_completed",
        "filings_research",
        {"citations_found": len(mda_ans.citations), "mode": mda_ans.llm_mode},
    )
    return {
        "filings_evidence": mda_ans.model_dump(mode="json"),
        "sources": srcs,
        "tool_calls": [{"node": "filings_research", "tool": "hybrid_rag_mda"}],
        "completed_nodes": ["filings_research"],
    }


async def earnings_analyst_node(state: AnalystState) -> dict[str, Any]:
    ticker = state["ticker"]
    await _emit(state, "node_started", "earnings_analyst", {"ticker": ticker})
    await _emit(
        state,
        "tool_call",
        "earnings_analyst",
        {"tool": "analysis.build_earnings_intelligence", "args": {"ticker": ticker}},
    )
    async with AsyncSessionLocal() as db:
        ea = await build_earnings_intelligence(ticker, db)

    src = {
        "label": f"Earnings Intelligence ({ea.comparisons[0].source if ea.comparisons else 'sec_edgar'})",
        "url": ea.guidance_highlights[0].source_url if ea.guidance_highlights else None,
        "filing_type": "EARNINGS",
        "as_of": ea.as_of.isoformat(),
    }
    await _emit(state, "source_discovered", "earnings_analyst", src)
    await _emit(
        state,
        "node_completed",
        "earnings_analyst",
        {"quarters_analyzed": len(ea.comparisons)},
    )
    return {
        "earnings_data": ea.model_dump(mode="json"),
        "sources": [src],
        "tool_calls": [{"node": "earnings_analyst", "tool": "build_earnings_intelligence"}],
        "completed_nodes": ["earnings_analyst"],
    }


async def transcript_analyst_node(state: AnalystState) -> dict[str, Any]:
    ticker = state["ticker"]
    await _emit(state, "node_started", "transcript_analyst", {"ticker": ticker})
    await _emit(
        state,
        "tool_call",
        "transcript_analyst",
        {"tool": "analysis.analyze_transcript_or_release", "args": {"ticker": ticker}},
    )
    try:
        async with AsyncSessionLocal() as db:
            tr = await analyze_transcript_or_release(ticker, db)
        src = {
            "label": f"Earnings Release / Transcript ({tr.source_type})",
            "url": tr.source_url,
            "filing_type": tr.source_type,
            "as_of": tr.as_of.isoformat(),
        }
        await _emit(state, "source_discovered", "transcript_analyst", src)
        await _emit(
            state,
            "node_completed",
            "transcript_analyst",
            {"source_type": tr.source_type, "commentary": len(tr.management_commentary)},
        )
        return {
            "transcript_data": tr.model_dump(mode="json"),
            "sources": [src],
            "tool_calls": [{"node": "transcript_analyst", "tool": "analyze_transcript_or_release"}],
            "completed_nodes": ["transcript_analyst"],
        }
    except Exception as exc:
        await _emit(state, "node_completed", "transcript_analyst", {"notice": str(exc)})
        return {
            "transcript_data": {"error": str(exc)},
            "tool_calls": [{"node": "transcript_analyst", "tool": "analyze_transcript_or_release"}],
            "completed_nodes": ["transcript_analyst"],
        }


async def competitor_node(state: AnalystState) -> dict[str, Any]:
    ticker = state["ticker"]
    await _emit(state, "node_started", "competitor", {"ticker": ticker})
    await _emit(
        state,
        "tool_call",
        "competitor",
        {"tool": "analysis.build_peer_comparison", "args": {"ticker": ticker}},
    )
    async with AsyncSessionLocal() as db:
        peers = await build_peer_comparison(ticker, db)

    src = {
        "label": f"Peer Comparison ({peers.discovery_source}, SIC {peers.sic or 'n/a'})",
        "url": None,
        "filing_type": "PEERS",
        "as_of": peers.as_of.isoformat(),
    }
    await _emit(state, "source_discovered", "competitor", src)
    await _emit(
        state,
        "node_completed",
        "competitor",
        {"peers_count": len(peers.peers), "source": peers.discovery_source},
    )
    return {
        "competitor_data": peers.model_dump(mode="json"),
        "sources": [src],
        "tool_calls": [{"node": "competitor", "tool": "build_peer_comparison"}],
        "completed_nodes": ["competitor"],
    }


async def risk_analyst_node(state: AnalystState) -> dict[str, Any]:
    ticker = state["ticker"]
    await _emit(state, "node_started", "risk_analyst", {"ticker": ticker})
    await _emit(
        state,
        "tool_call",
        "risk_analyst",
        {"tool": "rag.answer_company_question", "args": {"topic": "Item 1A Risk Factors"}},
    )
    async with AsyncSessionLocal() as db:
        risk_ans = await answer_company_question(
            ticker,
            "What are the primary operational, regulatory, supply chain, and financial risk factors?",
            db,
        )

    srcs = [
        {
            "label": f"{c.filing_type} {c.section_name} ({c.accession_number})",
            "url": c.sec_url,
            "filing_type": c.filing_type,
            "accession_number": c.accession_number,
            "as_of": risk_ans.as_of.isoformat(),
        }
        for c in risk_ans.citations
    ]
    for s in srcs[:2]:
        await _emit(state, "source_discovered", "risk_analyst", s)

    await _emit(
        state,
        "node_completed",
        "risk_analyst",
        {"risk_citations": len(risk_ans.citations)},
    )
    return {
        "risk_findings": risk_ans.model_dump(mode="json"),
        "sources": srcs,
        "tool_calls": [{"node": "risk_analyst", "tool": "hybrid_rag_risk_factors"}],
        "completed_nodes": ["risk_analyst"],
    }


async def human_review_pause_node(state: AnalystState) -> dict[str, Any]:
    await _emit(
        state,
        "paused_for_review",
        "human_review_gate",
        {"message": "Paused before final synthesis for human analyst review."},
    )
    return {
        "paused_for_review": True,
        "completed_nodes": ["human_review_gate"],
    }


def _metric_lookup(bundle_dict: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {m["metric_id"]: m for m in bundle_dict.get("metrics", [])}


async def report_synthesis_node(state: AnalystState) -> dict[str, Any]:
    ticker = state["ticker"]
    await _emit(state, "node_started", "report_synthesis", {"ticker": ticker})
    settings = get_settings()
    profile = state.get("profile", {})
    bundle = state.get("metrics_bundle", {})
    m_map = _metric_lookup(bundle)
    earnings = state.get("earnings_data", {})
    transcript = state.get("transcript_data", {})
    competitors = state.get("competitor_data", {})
    filings_ev = state.get("filings_evidence", {})
    risk_ev = state.get("risk_findings", {})
    reviewer_notes = state.get("reviewer_notes")

    def _m_ref(mid: str) -> MetricClaimRef | None:
        m = m_map.get(mid)
        if m and m.get("status") == "ok" and m.get("value") is not None:
            return MetricClaimRef(metric_id=mid, claimed_value=float(m["value"]), unit=m["unit"])
        return None

    xbrl_src = SourceRef(
        label=f"SEC EDGAR XBRL ({bundle.get('fiscal_period') or 'Annual'})",
        url=f"https://www.sec.gov/edgar/browse/?CIK={profile.get('cik', '')}",
        filing_type="XBRL",
        as_of=bundle.get("as_of"),
    )

    # 1. Company Overview claims
    overview_claims: list[ReportClaim] = [
        ReportClaim(
            claim_id="ov-1",
            text=(
                f"{profile.get('name', ticker)} ({ticker}) is listed on {profile.get('exchange') or 'US equity markets'} "
                f"under SEC CIK {profile.get('cik', 'n/a')} and SIC {profile.get('sic', 'n/a')} "
                f"({profile.get('sic_description') or 'US Issuer'})."
            ),
            source_refs=[
                SourceRef(
                    label=f"SEC EDGAR Submissions (CIK {profile.get('cik', '')})",
                    url=f"https://www.sec.gov/edgar/browse/?CIK={profile.get('cik', '')}",
                    filing_type="SUBMISSIONS",
                )
            ],
        )
    ]
    if reviewer_notes:
        clean_note, _ = sanitize_untrusted_text(reviewer_notes)
        overview_claims.append(
            ReportClaim(
                claim_id="ov-reviewer",
                text=f"Analyst review note incorporated: {clean_note}",
                source_refs=[SourceRef(label="Human Analyst Review Gate", url=None)],
            )
        )

    # 2. Historical Performance claims (strictly using verified Python metrics)
    perf_claims: list[ReportClaim] = []
    for mid, fmt_desc in [
        ("revenue_growth_yoy", "YoY revenue growth"),
        ("gross_margin", "Gross margin"),
        ("operating_margin", "Operating margin"),
        ("net_margin", "Net margin"),
        ("roe", "Return on average equity (ROE)"),
        ("free_cash_flow", "Free cash flow"),
    ]:
        ref = _m_ref(mid)
        if ref:
            val_str = (
                f"{ref.claimed_value:.2f}%"
                if ref.unit == "percent"
                else (
                    f"${ref.claimed_value / 1e9:.2f}B"
                    if ref.unit == "USD" and abs(ref.claimed_value) >= 1e9
                    else f"{ref.claimed_value:.2f}"
                )
            )
            perf_claims.append(
                ReportClaim(
                    claim_id=f"perf-{mid}",
                    text=f"{fmt_desc} for {bundle.get('fiscal_period') or 'latest annual period'} is {val_str}.",
                    metric_refs=[ref],
                    source_refs=[xbrl_src],
                )
            )

    for idx, cit in enumerate(filings_ev.get("citations", [])[:2], start=1):
        perf_claims.append(
            ReportClaim(
                claim_id=f"perf-rag-{idx}",
                text=f"Filing context ({cit['filing_type']} {cit['section_name']}): {cit['excerpt'][:280]}...",
                source_refs=[
                    SourceRef(
                        label=f"{cit['filing_type']} {cit['section_name']}",
                        url=cit.get("sec_url"),
                        filing_type=cit.get("filing_type"),
                        accession_number=cit.get("accession_number"),
                    )
                ],
            )
        )

    # 3. Earnings Insights claims
    earn_claims: list[ReportClaim] = []
    cmps = earnings.get("comparisons", [])
    if cmps:
        latest = cmps[0]
        q_parts = [f"Latest reported quarter {latest['fiscal_period']} (ended {latest['period_end']})"]
        if latest.get("revenue_actual") is not None:
            q_parts.append(f"recorded revenue of ${latest['revenue_actual'] / 1e9:.2f}B")
        if latest.get("revenue_yoy_pct") is not None:
            q_parts.append(f"({latest['revenue_yoy_pct']:+.2f}% YoY)")
        if latest.get("eps_actual") is not None:
            q_parts.append(f"and diluted EPS of ${latest['eps_actual']:.2f}")
        earn_claims.append(
            ReportClaim(
                claim_id="earn-1",
                text=" ".join(q_parts) + ".",
                source_refs=[
                    SourceRef(
                        label=f"Earnings Data ({latest.get('source', 'sec_edgar')})",
                        url=transcript.get("source_url"),
                    )
                ],
            )
        )
    for idx, item in enumerate(transcript.get("outlook", [])[:2], start=1):
        earn_claims.append(
            ReportClaim(
                claim_id=f"earn-out-{idx}",
                text=item["text"],
                source_refs=[
                    SourceRef(
                        label=item.get("source_label", "Earnings Release"),
                        url=item.get("source_url"),
                    )
                ],
            )
        )

    # 4. Competitive Positioning claims
    comp_claims: list[ReportClaim] = []
    peer_rows = competitors.get("peers", [])
    if peer_rows:
        peer_names = ", ".join(p["ticker"] for p in peer_rows if not p.get("is_target"))
        comp_claims.append(
            ReportClaim(
                claim_id="comp-1",
                text=(
                    f"Peer comparison via {competitors.get('discovery_source', 'sec_edgar_sic')} "
                    f"(SIC {competitors.get('sic', 'n/a')}) includes: {peer_names or 'no same-SIC peers found'}."
                ),
                source_refs=[
                    SourceRef(
                        label=f"Peer Discovery ({competitors.get('discovery_source', 'sec_edgar_sic')})"
                    )
                ],
            )
        )

    # 5. Risk Factors claims
    risk_claims: list[ReportClaim] = []
    for idx, cit in enumerate(risk_ev.get("citations", [])[:3], start=1):
        risk_claims.append(
            ReportClaim(
                claim_id=f"risk-{idx}",
                text=f"Disclosed risk ({cit['filing_type']} {cit['section_name']}): {cit['excerpt'][:280]}...",
                source_refs=[
                    SourceRef(
                        label=f"{cit['filing_type']} {cit['section_name']}",
                        url=cit.get("sec_url"),
                        filing_type=cit.get("filing_type"),
                        accession_number=cit.get("accession_number"),
                    )
                ],
            )
        )

    # Optional LLM narrative enrichment while strictly preserving metric_refs & source_refs
    chat_model, _ = get_chat_model(settings)
    if chat_model is not None and perf_claims:
        from langchain_core.messages import HumanMessage, SystemMessage

        try:
            verified_summary_payload = {
                "ticker": ticker,
                "metrics": [
                    {"metric_id": m["metric_id"], "label": m["label"], "value": m["value"], "unit": m["unit"]}
                    for m in bundle.get("metrics", [])
                    if m.get("status") == "ok"
                ],
                "reviewer_notes": reviewer_notes,
            }
            resp = await chat_model.ainvoke(
                [
                    SystemMessage(
                        content=(
                            "Write a concise 2-sentence executive synthesis of the verified metrics JSON below. "
                            "Do NOT compute any new numbers; reference only the exact metric values given."
                        )
                    ),
                    HumanMessage(content=json.dumps(verified_summary_payload)),
                ]
            )
            exec_text = str(resp.content).strip()
            if exec_text:
                overview_claims.append(
                    ReportClaim(
                        claim_id="ov-llm-exec",
                        text=exec_text,
                        source_refs=[xbrl_src],
                    )
                )
        except Exception:
            pass

    sections = [
        ReportSection(section_id="overview", title="Company Overview", claims=overview_claims),
        ReportSection(
            section_id="historical_performance",
            title="Historical Financial Performance",
            claims=perf_claims,
        ),
        ReportSection(
            section_id="earnings_insights",
            title="Earnings & Management Outlook",
            claims=earn_claims,
        ),
        ReportSection(
            section_id="competitive_positioning",
            title="Competitive Positioning",
            claims=comp_claims,
        ),
        ReportSection(section_id="key_risks", title="Key Risks & Headwinds", claims=risk_claims),
    ]

    await _emit(
        state,
        "node_completed",
        "report_synthesis",
        {"draft_sections": len(sections), "draft_claims": sum(len(s.claims) for s in sections)},
    )
    return {
        "draft_sections": [s.model_dump(mode="json") for s in sections],
        "tool_calls": [{"node": "report_synthesis", "tool": "synthesize_grounded_sections"}],
        "completed_nodes": ["report_synthesis"],
    }


async def verification_node(state: AnalystState) -> dict[str, Any]:
    """Deterministic Verification Agent: recomputes every metric and enforces source attribution."""
    ticker = state["ticker"]
    await _emit(state, "node_started", "verification", {"ticker": ticker})

    inc = [FinancialStatement(**s) for s in state.get("annual_income", [])]
    bal = [FinancialStatement(**s) for s in state.get("annual_balance", [])]
    cf = [FinancialStatement(**s) for s in state.get("annual_cashflow", [])]
    quote_dict = state.get("quote")
    quote = NormalizedQuote(**quote_dict) if quote_dict else None

    recomputed_bundle = compute_company_metrics(
        ticker=ticker,
        period_type="annual",
        income_statements=inc,
        balance_sheets=bal,
        cashflow_statements=cf,
        quote=quote,
    )
    recomputed_map = {m.metric_id: m for m in recomputed_bundle.metrics}

    draft_sections = [ReportSection(**s) for s in state.get("draft_sections", [])]
    verified_sections: list[ReportSection] = []
    audit_entries: list[VerificationAuditEntry] = []
    total_claims = 0
    verified_claims = 0
    removed_claims = 0

    for sec in draft_sections:
        kept_claims: list[ReportClaim] = []
        for claim in sec.claims:
            total_claims += 1
            # 1. Source check
            valid_sources = [sr for sr in claim.source_refs if sr.label and sr.label.strip()]
            if not valid_sources:
                removed_claims += 1
                audit_entries.append(
                    VerificationAuditEntry(
                        claim_id=claim.claim_id,
                        section_title=sec.title,
                        status="flagged_removed",
                        detail="Removed claim lacking a verifiable source reference.",
                    )
                )
                continue

            # 2. Deterministic metric recomputation check
            metric_failed = False
            for mref in claim.metric_refs:
                recomp = recomputed_map.get(mref.metric_id)
                if recomp is None or recomp.status != "ok" or recomp.value is None:
                    metric_failed = True
                    audit_entries.append(
                        VerificationAuditEntry(
                            claim_id=claim.claim_id,
                            section_title=sec.title,
                            status="flagged_removed",
                            detail=(
                                f"Removed claim referencing '{mref.metric_id}' whose recomputed status is "
                                f"'{recomp.status if recomp else 'unknown'}'."
                            ),
                        )
                    )
                    break
                tol = max(0.05, abs(recomp.value) * 0.005)
                if abs(mref.claimed_value - recomp.value) > tol:
                    metric_failed = True
                    audit_entries.append(
                        VerificationAuditEntry(
                            claim_id=claim.claim_id,
                            section_title=sec.title,
                            status="flagged_removed",
                            detail=(
                                f"Removed claim for '{mref.metric_id}': claimed {mref.claimed_value} "
                                f"diverged from recomputed {recomp.value}."
                            ),
                        )
                    )
                    break

            if metric_failed:
                removed_claims += 1
                continue

            verified_claims += 1
            kept_claims.append(claim)
            audit_entries.append(
                VerificationAuditEntry(
                    claim_id=claim.claim_id,
                    section_title=sec.title,
                    status="verified",
                    detail=(
                        f"Verified against {len(valid_sources)} source(s) and "
                        f"{len(claim.metric_refs)} recomputed metric(s)."
                    ),
                )
            )

        verified_sections.append(
            ReportSection(section_id=sec.section_id, title=sec.title, claims=kept_claims)
        )

    audit = VerificationAudit(
        total_claims=total_claims,
        verified_claims=verified_claims,
        removed_claims=removed_claims,
        recomputed_metrics_count=len(recomputed_bundle.metrics),
        passed=(removed_claims == 0 and verified_claims > 0),
        checked_at=datetime.now(UTC),
        entries=audit_entries,
    )

    await _emit(
        state,
        "verification_result",
        "verification",
        {
            "total_claims": total_claims,
            "verified_claims": verified_claims,
            "removed_claims": removed_claims,
            "passed": audit.passed,
        },
    )
    await _emit(state, "node_completed", "verification", {"passed": audit.passed})
    return {
        "metrics_bundle": recomputed_bundle.model_dump(mode="json"),
        "verified_sections": [s.model_dump(mode="json") for s in verified_sections],
        "verification_audit": audit.model_dump(mode="json"),
        "paused_for_review": False,
        "tool_calls": [{"node": "verification", "tool": "recompute_metrics_and_verify_sources"}],
        "completed_nodes": ["verification"],
    }


def _route_after_risk(state: AnalystState) -> str:
    if state.get("require_human_review") and not state.get("approved_by_human"):
        return "human_review_pause"
    return "report_synthesis"


def build_analyst_graph():
    builder = StateGraph(AnalystState)
    builder.add_node("orchestrator", orchestrator_node)
    builder.add_node("financial_data", financial_data_node)
    builder.add_node("filings_research", filings_research_node)
    builder.add_node("earnings_analyst", earnings_analyst_node)
    builder.add_node("transcript_analyst", transcript_analyst_node)
    builder.add_node("competitor", competitor_node)
    builder.add_node("risk_analyst", risk_analyst_node)
    builder.add_node("human_review_pause", human_review_pause_node)
    builder.add_node("report_synthesis", report_synthesis_node)
    builder.add_node("verification", verification_node)

    builder.add_edge(START, "orchestrator")
    for parallel_node in (
        "financial_data",
        "filings_research",
        "earnings_analyst",
        "transcript_analyst",
        "competitor",
    ):
        builder.add_edge("orchestrator", parallel_node)

    builder.add_edge(
        [
            "financial_data",
            "filings_research",
            "earnings_analyst",
            "transcript_analyst",
            "competitor",
        ],
        "risk_analyst",
    )
    builder.add_conditional_edges(
        "risk_analyst",
        _route_after_risk,
        {
            "human_review_pause": "human_review_pause",
            "report_synthesis": "report_synthesis",
        },
    )
    builder.add_edge("human_review_pause", END)
    builder.add_edge("report_synthesis", "verification")
    builder.add_edge("verification", END)
    return builder.compile()


def build_resume_graph():
    builder = StateGraph(AnalystState)
    builder.add_node("report_synthesis", report_synthesis_node)
    builder.add_node("verification", verification_node)
    builder.add_edge(START, "report_synthesis")
    builder.add_edge("report_synthesis", "verification")
    builder.add_edge("verification", END)
    return builder.compile()


analyst_graph = build_analyst_graph()
resume_graph = build_resume_graph()


def new_run_id() -> str:
    return f"run_{uuid.uuid4().hex[:12]}"
