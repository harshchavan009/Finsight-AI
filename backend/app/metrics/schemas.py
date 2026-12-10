from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

MetricStatus = Literal["ok", "undefined", "insufficient_data"]


class MetricInputRef(BaseModel):
    name: str
    value: float | None = None
    unit: str | None = None
    source: str
    concept: str | None = None
    accession_number: str | None = None
    filed_date: str | None = None
    period_end: str | None = None


class MetricResult(BaseModel):
    metric_id: str
    label: str
    value: float | None = None
    unit: Literal["ratio", "percent", "USD", "multiple"]
    formula: str
    inputs: dict[str, MetricInputRef] = Field(default_factory=dict)
    status: MetricStatus
    reason: str | None = None
    as_of: datetime
    fiscal_period: str | None = None


class CompanyMetricsBundle(BaseModel):
    ticker: str
    period_type: Literal["annual", "quarterly"]
    period_end: str | None = None
    fiscal_period: str | None = None
    as_of: datetime
    metrics: list[MetricResult] = Field(default_factory=list)
