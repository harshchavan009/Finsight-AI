import operator
from datetime import datetime
from typing import Annotated, Any, TypedDict

from pydantic import BaseModel, Field


class SourceRef(BaseModel):
    label: str
    url: str | None = None
    filing_type: str | None = None
    accession_number: str | None = None
    as_of: str | None = None


class MetricClaimRef(BaseModel):
    metric_id: str
    claimed_value: float
    unit: str


class ReportClaim(BaseModel):
    claim_id: str
    text: str
    metric_refs: list[MetricClaimRef] = Field(default_factory=list)
    source_refs: list[SourceRef] = Field(default_factory=list)


class ReportSection(BaseModel):
    section_id: str
    title: str
    claims: list[ReportClaim] = Field(default_factory=list)


class VerificationAuditEntry(BaseModel):
    claim_id: str
    section_title: str
    status: str  # verified | flagged_removed | metric_corrected
    detail: str


class VerificationAudit(BaseModel):
    total_claims: int
    verified_claims: int
    removed_claims: int
    recomputed_metrics_count: int
    passed: bool
    checked_at: datetime
    entries: list[VerificationAuditEntry] = Field(default_factory=list)


class AnalystState(TypedDict, total=False):
    run_id: str
    ticker: str
    require_human_review: bool
    approved_by_human: bool
    reviewer_notes: str | None

    # Outputs from parallel branches
    profile: dict[str, Any]
    annual_income: list[dict[str, Any]]
    annual_balance: list[dict[str, Any]]
    annual_cashflow: list[dict[str, Any]]
    quote: dict[str, Any] | None
    quote_notice: dict[str, Any] | None
    metrics_bundle: dict[str, Any]

    filings_evidence: dict[str, Any]
    earnings_data: dict[str, Any]
    transcript_data: dict[str, Any]
    competitor_data: dict[str, Any]
    risk_findings: dict[str, Any]

    # Synthesis & Verification
    draft_sections: list[dict[str, Any]]
    verified_sections: list[dict[str, Any]]
    verification_audit: dict[str, Any]
    paused_for_review: bool

    # Reducers merged safely across parallel nodes
    sources: Annotated[list[dict[str, Any]], operator.add]
    tool_calls: Annotated[list[dict[str, Any]], operator.add]
    completed_nodes: Annotated[list[str], operator.add]
    errors: Annotated[list[str], operator.add]
