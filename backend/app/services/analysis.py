import asyncio
import re
from datetime import UTC, datetime
from typing import Literal

from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import UploadedTranscript
from app.metrics.calculator import (
    calc_diluted_eps_growth,
    calc_ebitda_margin,
    calc_gross_margin,
    calc_net_margin,
    calc_operating_margin,
    calc_revenue_growth,
)
from app.metrics.schemas import MetricInputRef
from app.metrics.service import compute_company_metrics
from app.providers.base import ProviderError
from app.providers.schemas import (
    DataProvenance,
    EarningsEvent,
    FinancialStatement,
    TranscriptDocument,
)
from app.services.market_data import ProviderNotice, market_data_service


class StatementTrendPoint(BaseModel):
    period_label: str
    period_end: str
    revenue: float | None = None
    net_income: float | None = None
    operating_income: float | None = None
    revenue_growth_pct: float | None = None
    gross_margin_pct: float | None = None
    operating_margin_pct: float | None = None
    net_margin_pct: float | None = None
    ebitda_margin_pct: float | None = None


class StatementsAnalysisResponse(BaseModel):
    ticker: str
    statement_type: Literal["income_statement", "balance_sheet", "cash_flow"]
    period_type: Literal["annual", "quarterly"]
    as_of: datetime
    statements: list[FinancialStatement]
    trend_series: list[StatementTrendPoint] = Field(default_factory=list)


class EarningsQuarterComparison(BaseModel):
    fiscal_period: str
    period_end: str
    report_date: str | None = None
    revenue_actual: float | None = None
    revenue_estimate: float | None = None
    revenue_surprise_percent: float | None = None
    revenue_qoq_pct: float | None = None
    revenue_yoy_pct: float | None = None
    eps_actual: float | None = None
    eps_estimate: float | None = None
    eps_surprise_percent: float | None = None
    eps_qoq_pct: float | None = None
    eps_yoy_pct: float | None = None
    source: str


class CitedHighlight(BaseModel):
    text: str
    source_label: str
    source_url: str | None = None


class EarningsIntelligenceResponse(BaseModel):
    ticker: str
    as_of: datetime
    events: list[EarningsEvent]
    comparisons: list[EarningsQuarterComparison]
    guidance_highlights: list[CitedHighlight] = Field(default_factory=list)
    notice: ProviderNotice | None = None


class UploadedTranscriptSummary(BaseModel):
    id: int
    ticker: str
    title: str
    fiscal_year: int | None = None
    fiscal_quarter: int | None = None
    report_date: str | None = None
    uploaded_at: datetime


class TranscriptAnalysisResponse(BaseModel):
    ticker: str
    as_of: datetime
    source_type: str
    source_url: str | None = None
    report_date: str | None = None
    fiscal_year: int | None = None
    fiscal_quarter: int | None = None
    document_length: int
    management_commentary: list[CitedHighlight] = Field(default_factory=list)
    outlook: list[CitedHighlight] = Field(default_factory=list)
    analyst_questions: list[CitedHighlight] = Field(default_factory=list)
    recurring_concerns: list[CitedHighlight] = Field(default_factory=list)
    qa_notice: str | None = None
    raw_excerpt: str
    uploaded_transcripts: list[UploadedTranscriptSummary] = Field(default_factory=list)


class PeerComparisonRow(BaseModel):
    ticker: str
    name: str
    is_target: bool
    cik: str | None = None
    sic: str | None = None
    fiscal_period: str | None = None
    revenue_growth_yoy: float | None = None
    gross_margin: float | None = None
    operating_margin: float | None = None
    net_margin: float | None = None
    debt_to_equity: float | None = None
    free_cash_flow: float | None = None
    pe_ratio: float | None = None
    ev_to_ebitda: float | None = None
    source: str
    as_of: datetime
    error: str | None = None


class PeersComparisonResponse(BaseModel):
    ticker: str
    sic: str | None = None
    sic_description: str | None = None
    discovery_source: str
    as_of: datetime
    peers: list[PeerComparisonRow]
    notice: ProviderNotice | None = None


def _find_val(stmt: FinancialStatement, key: str) -> float | None:
    item = next((i for i in stmt.items if i.key == key), None)
    return item.value if item else None


def _ref(stmt: FinancialStatement, key: str) -> MetricInputRef:
    item = next((i for i in stmt.items if i.key == key), None)
    return MetricInputRef(
        name=key,
        value=item.value if item else None,
        unit=item.currency if item else stmt.currency,
        source=stmt.provenance.source,
        period_end=stmt.period_end,
    )


def _split_sentences(text: str) -> list[str]:
    normalized = re.sub(r"\s+", " ", text).strip()
    if not normalized:
        return []
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9$])", normalized)
    return [p.strip() for p in parts if 40 <= len(p.strip()) <= 500]


def _extract_highlights(
    text: str,
    source_label: str,
    source_url: str | None,
) -> tuple[
    list[CitedHighlight],
    list[CitedHighlight],
    list[CitedHighlight],
    list[CitedHighlight],
]:
    sentences = _split_sentences(text)
    commentary: list[CitedHighlight] = []
    outlook: list[CitedHighlight] = []
    questions: list[CitedHighlight] = []
    concerns: list[CitedHighlight] = []

    outlook_kw = ("guidance", "outlook", "expect", "anticipate", "forecast", "next quarter", "full year", "fiscal")
    concern_kw = (
        "risk",
        "headwind",
        "uncertainty",
        "tariff",
        "inflation",
        "macro",
        "competition",
        "supply",
        "regulatory",
        "challenge",
        "pressure",
        "decline",
    )
    mgmt_kw = (
        "revenue",
        "margin",
        "growth",
        "record",
        "operating",
        "cash flow",
        "quarter",
        "pleased",
        "strong",
        "delivered",
        "ceo",
        "cfo",
    )

    # Check line-based Q&A turns first for call transcripts
    for line in text.splitlines():
        cleaned_line = line.strip()
        if (
            40 <= len(cleaned_line) <= 450
            and ("?" in cleaned_line or re.match(r"^(Analyst|Q:|Question)\b", cleaned_line, re.I))
            and not cleaned_line.lower().startswith("http")
        ):
            questions.append(
                CitedHighlight(text=cleaned_line, source_label=source_label, source_url=source_url)
            )
            if len(questions) >= 6:
                break

    for sent in sentences:
        low = sent.lower()
        if any(k in low for k in outlook_kw) and len(outlook) < 6:
            outlook.append(CitedHighlight(text=sent, source_label=source_label, source_url=source_url))
        if any(k in low for k in concern_kw) and len(concerns) < 6:
            concerns.append(CitedHighlight(text=sent, source_label=source_label, source_url=source_url))
        if any(k in low for k in mgmt_kw) and len(commentary) < 6:
            commentary.append(
                CitedHighlight(text=sent, source_label=source_label, source_url=source_url)
            )
        if not questions and "?" in sent and len(questions) < 6:
            questions.append(CitedHighlight(text=sent, source_label=source_label, source_url=source_url))

    return commentary, outlook, questions, concerns


async def build_statements_analysis(
    ticker: str,
    statement_type: Literal["income_statement", "balance_sheet", "cash_flow"],
    period_type: Literal["annual", "quarterly"],
    db: AsyncSession,
) -> StatementsAnalysisResponse:
    resolved, _, _ = await market_data_service.sec.resolve_cik(ticker, db=db)
    stmts = await market_data_service.get_statements(
        resolved, statement_type=statement_type, period_type=period_type, db=db
    )

    # Trend chart uses income statements (even if viewing balance/cashflow, fetch income if needed)
    inc_stmts = (
        stmts
        if statement_type == "income_statement"
        else await market_data_service.get_statements(
            resolved, statement_type="income_statement", period_type=period_type, db=db
        )
    )

    trend_series: list[StatementTrendPoint] = []
    # inc_stmts is sorted descending by period_end; iterate oldest -> newest for charts
    chrono = list(reversed(inc_stmts))
    for idx, s in enumerate(chrono):
        prev = chrono[idx - 1] if idx > 0 else None
        rev_g = (
            calc_revenue_growth(_ref(s, "revenue"), _ref(prev, "revenue")).value
            if prev is not None
            else None
        )
        gm = calc_gross_margin(
            _ref(s, "gross_profit"), _ref(s, "revenue"), _ref(s, "cost_of_revenue")
        ).value
        om = calc_operating_margin(_ref(s, "operating_income"), _ref(s, "revenue")).value
        nm = calc_net_margin(_ref(s, "net_income"), _ref(s, "revenue")).value
        em = calc_ebitda_margin(
            _ref(s, "operating_income"), _ref(s, "depreciation_amortization"), _ref(s, "revenue")
        ).value
        trend_series.append(
            StatementTrendPoint(
                period_label=f"{s.fiscal_year} {s.fiscal_period}",
                period_end=s.period_end,
                revenue=_find_val(s, "revenue"),
                net_income=_find_val(s, "net_income"),
                operating_income=_find_val(s, "operating_income"),
                revenue_growth_pct=rev_g,
                gross_margin_pct=gm,
                operating_margin_pct=om,
                net_margin_pct=nm,
                ebitda_margin_pct=em,
            )
        )

    return StatementsAnalysisResponse(
        ticker=resolved,
        statement_type=statement_type,
        period_type=period_type,
        as_of=datetime.now(UTC),
        statements=stmts,
        trend_series=trend_series,
    )


async def build_earnings_intelligence(
    ticker: str, db: AsyncSession
) -> EarningsIntelligenceResponse:
    resolved, _, _ = await market_data_service.sec.resolve_cik(ticker, db=db)
    events, notice = await market_data_service.get_earnings_with_fallback(resolved, db=db)
    inc_q = await market_data_service.sec.get_financial_statements(
        resolved, "income_statement", "quarterly", db=db
    )

    # Match FMP earnings events if available by closest date, otherwise align on quarterly statements
    event_by_date = {e.fiscal_date_ending: e for e in events}
    comparisons: list[EarningsQuarterComparison] = []
    for idx, stmt in enumerate(inc_q[:8]):
        qoq_stmt = inc_q[idx + 1] if idx + 1 < len(inc_q) else None
        yoy_stmt = inc_q[idx + 4] if idx + 4 < len(inc_q) else None

        rev_qoq = (
            calc_revenue_growth(_ref(stmt, "revenue"), _ref(qoq_stmt, "revenue")).value
            if qoq_stmt
            else None
        )
        rev_yoy = (
            calc_revenue_growth(_ref(stmt, "revenue"), _ref(yoy_stmt, "revenue")).value
            if yoy_stmt
            else None
        )
        eps_qoq = (
            calc_diluted_eps_growth(_ref(stmt, "eps_diluted"), _ref(qoq_stmt, "eps_diluted")).value
            if qoq_stmt
            else None
        )
        eps_yoy = (
            calc_diluted_eps_growth(_ref(stmt, "eps_diluted"), _ref(yoy_stmt, "eps_diluted")).value
            if yoy_stmt
            else None
        )
        ev = event_by_date.get(stmt.period_end)
        comparisons.append(
            EarningsQuarterComparison(
                fiscal_period=f"{stmt.fiscal_year} {stmt.fiscal_period}",
                period_end=stmt.period_end,
                report_date=ev.report_date if ev else stmt.filed_date,
                revenue_actual=_find_val(stmt, "revenue"),
                revenue_estimate=ev.revenue_estimate if ev else None,
                revenue_surprise_percent=ev.revenue_surprise_percent if ev else None,
                revenue_qoq_pct=rev_qoq,
                revenue_yoy_pct=rev_yoy,
                eps_actual=_find_val(stmt, "eps_diluted"),
                eps_estimate=ev.eps_estimate if ev else None,
                eps_surprise_percent=ev.eps_surprise_percent if ev else None,
                eps_qoq_pct=eps_qoq,
                eps_yoy_pct=eps_yoy,
                source=ev.provenance.source if ev else stmt.provenance.source,
            )
        )

    guidance: list[CitedHighlight] = []
    try:
        doc = await market_data_service.get_earnings_release_or_transcript(
            resolved, fiscal_year=None, fiscal_quarter=None, db=db
        )
        _, outlook_list, _, _ = _extract_highlights(
            doc.content, doc.provenance.source, doc.source_url
        )
        guidance = outlook_list[:4]
    except ProviderError:
        guidance = []

    return EarningsIntelligenceResponse(
        ticker=resolved,
        as_of=datetime.now(UTC),
        events=events,
        comparisons=comparisons,
        guidance_highlights=guidance,
        notice=notice,
    )


async def analyze_transcript_or_release(
    ticker: str,
    db: AsyncSession,
    *,
    fiscal_year: int | None = None,
    fiscal_quarter: int | None = None,
    uploaded_id: int | None = None,
) -> TranscriptAnalysisResponse:
    resolved, _, _ = await market_data_service.sec.resolve_cik(ticker, db=db)

    uploaded_rows = (
        await db.execute(
            select(UploadedTranscript)
            .where(UploadedTranscript.ticker == resolved)
            .order_by(desc(UploadedTranscript.uploaded_at))
        )
    ).scalars().all()

    uploads_summary = [
        UploadedTranscriptSummary(
            id=r.id,
            ticker=r.ticker,
            title=r.title,
            fiscal_year=r.fiscal_year,
            fiscal_quarter=r.fiscal_quarter,
            report_date=r.report_date,
            uploaded_at=r.uploaded_at,
        )
        for r in uploaded_rows
    ]

    doc: TranscriptDocument | None = None
    if uploaded_id is not None:
        chosen = next((r for r in uploaded_rows if r.id == uploaded_id), None)
        if chosen is not None:
            doc = TranscriptDocument(
                ticker=resolved,
                fiscal_year=chosen.fiscal_year,
                fiscal_quarter=chosen.fiscal_quarter,
                report_date=chosen.report_date,
                source_type="user_upload",
                source_url=None,
                content=chosen.content,
                provenance=DataProvenance(
                    source=f"user_upload:{chosen.title}",
                    as_of=chosen.uploaded_at,
                    is_delayed=False,
                    feed_type="filing",
                ),
            )

    if doc is None:
        doc = await market_data_service.get_earnings_release_or_transcript(
            resolved, fiscal_year=fiscal_year, fiscal_quarter=fiscal_quarter, db=db
        )

    commentary, outlook, questions, concerns = _extract_highlights(
        doc.content, doc.provenance.source, doc.source_url
    )

    qa_notice: str | None = None
    if doc.source_type == "edgar_exhibit_99_1" and not questions:
        qa_notice = (
            "Source is an SEC 8-K Exhibit 99.1 earnings release (provider call transcript unavailable on current plan). "
            "Exhibit 99.1 releases do not include live analyst Q&A; upload a call transcript below to extract Q&A turns."
        )

    return TranscriptAnalysisResponse(
        ticker=resolved,
        as_of=datetime.now(UTC),
        source_type=doc.source_type,
        source_url=doc.source_url,
        report_date=doc.report_date,
        fiscal_year=doc.fiscal_year,
        fiscal_quarter=doc.fiscal_quarter,
        document_length=len(doc.content),
        management_commentary=commentary,
        outlook=outlook,
        analyst_questions=questions,
        recurring_concerns=concerns,
        qa_notice=qa_notice,
        raw_excerpt=doc.content[:3000],
        uploaded_transcripts=uploads_summary,
    )


async def build_peer_comparison(ticker: str, db: AsyncSession) -> PeersComparisonResponse:
    profile = await market_data_service.sec.get_company_profile(ticker, db=db)

    peer_candidates: list[dict[str, str]] = []
    discovery_source = "sec_edgar_sic"
    notice: ProviderNotice | None = None

    try:
        fmp_peers = await market_data_service.fmp.get_peers(profile.ticker)
        if fmp_peers:
            discovery_source = "fmp_stock_peers"
            peer_candidates = [
                {"ticker": p.ticker, "name": p.name or p.ticker, "cik": "", "sic": profile.sic or ""}
                for p in fmp_peers[:4]
            ]
    except ProviderError as exc:
        notice = ProviderNotice(
            provider="fmp",
            status="fallback_sec_edgar_sic",
            message=f"{exc.message} Discovered industry peers via SEC EDGAR SIC {profile.sic or 'n/a'}.",
        )

    if not peer_candidates:
        peer_candidates = await market_data_service.sec.get_sic_peers(
            profile.sic, db=db, exclude_ticker=profile.ticker, limit=4
        )

    targets = [
        {
            "ticker": profile.ticker,
            "name": profile.name,
            "cik": profile.cik or "",
            "sic": profile.sic or "",
            "is_target": True,
        }
    ] + [{**p, "is_target": False} for p in peer_candidates]

    async def _compute_row(entry: dict) -> PeerComparisonRow:
        sym = str(entry["ticker"])
        now = datetime.now(UTC)
        try:
            inc = await market_data_service.sec.get_financial_statements(
                sym, "income_statement", "annual", db=db
            )
            bal = await market_data_service.sec.get_financial_statements(
                sym, "balance_sheet", "annual", db=db
            )
            cf = await market_data_service.sec.get_financial_statements(
                sym, "cash_flow", "annual", db=db
            )
            quote, _ = await market_data_service.get_quote_with_notice(sym)
            bundle = compute_company_metrics(
                ticker=sym,
                period_type="annual",
                income_statements=inc,
                balance_sheets=bal,
                cashflow_statements=cf,
                quote=quote,
            )
            m_map = {m.metric_id: (m.value if m.status == "ok" else None) for m in bundle.metrics}
            return PeerComparisonRow(
                ticker=sym,
                name=str(entry.get("name") or sym),
                is_target=bool(entry.get("is_target")),
                cik=entry.get("cik") or None,
                sic=entry.get("sic") or None,
                fiscal_period=bundle.fiscal_period,
                revenue_growth_yoy=m_map.get("revenue_growth_yoy"),
                gross_margin=m_map.get("gross_margin"),
                operating_margin=m_map.get("operating_margin"),
                net_margin=m_map.get("net_margin"),
                debt_to_equity=m_map.get("debt_to_equity"),
                free_cash_flow=m_map.get("free_cash_flow"),
                pe_ratio=m_map.get("pe_ratio"),
                ev_to_ebitda=m_map.get("ev_to_ebitda"),
                source="sec_edgar_xbrl",
                as_of=now,
            )
        except Exception as exc:
            return PeerComparisonRow(
                ticker=sym,
                name=str(entry.get("name") or sym),
                is_target=bool(entry.get("is_target")),
                cik=entry.get("cik") or None,
                sic=entry.get("sic") or None,
                source="sec_edgar_xbrl",
                as_of=now,
                error=str(exc),
            )

    rows = await asyncio.gather(*[_compute_row(t) for t in targets])
    return PeersComparisonResponse(
        ticker=profile.ticker,
        sic=profile.sic,
        sic_description=profile.sic_description,
        discovery_source=discovery_source,
        as_of=datetime.now(UTC),
        peers=list(rows),
        notice=notice,
    )
