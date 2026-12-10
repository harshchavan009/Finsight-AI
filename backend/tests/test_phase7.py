from datetime import UTC, datetime

import pytest

from app.agents.graph import _route_after_risk, verification_node
from app.providers.schemas import DataProvenance, FinancialStatement, StatementLineItem


def _stmt(stmt_type: str, fy: int, end: str, vals: dict[str, float]) -> dict:
    return FinancialStatement(
        ticker="TEST",
        statement_type=stmt_type,  # type: ignore[arg-type]
        period_type="annual",
        fiscal_year=fy,
        fiscal_period="FY",
        period_end=end,
        currency="USD",
        items=[
            StatementLineItem(key=k, label=k, value=v, currency="USD", unit="USD")
            for k, v in vals.items()
        ],
        provenance=DataProvenance(source="sec_edgar_xbrl", as_of=datetime.now(UTC)),
    ).model_dump(mode="json")


def test_hitl_routing():
    assert _route_after_risk({"require_human_review": True, "approved_by_human": False}) == "human_review_pause"
    assert _route_after_risk({"require_human_review": True, "approved_by_human": True}) == "report_synthesis"
    assert _route_after_risk({"require_human_review": False, "approved_by_human": False}) == "report_synthesis"


@pytest.mark.asyncio
async def test_verification_node_removes_hallucinated_numbers_and_unsourced_claims():
    inc_2025 = _stmt(
        "income_statement",
        2025,
        "2025-12-31",
        {"revenue": 200.0, "gross_profit": 100.0, "operating_income": 50.0, "net_income": 40.0},
    )
    inc_2024 = _stmt("income_statement", 2024, "2024-12-31", {"revenue": 160.0})
    bal_2025 = _stmt(
        "balance_sheet",
        2025,
        "2025-12-31",
        {"current_assets": 100.0, "current_liabilities": 50.0, "stockholders_equity": 100.0},
    )
    bal_2024 = _stmt("balance_sheet", 2024, "2024-12-31", {"stockholders_equity": 100.0})
    cf_2025 = _stmt(
        "cash_flow",
        2025,
        "2025-12-31",
        {"operating_cash_flow": 60.0, "capital_expenditures": 10.0},
    )

    state = {
        "run_id": "run_test_verify",
        "ticker": "TEST",
        "annual_income": [inc_2025, inc_2024],
        "annual_balance": [bal_2025, bal_2024],
        "annual_cashflow": [cf_2025],
        "quote": None,
        "draft_sections": [
            {
                "section_id": "perf",
                "title": "Performance",
                "claims": [
                    {
                        "claim_id": "valid-gm",
                        "text": "Gross margin was 50.00%.",
                        "metric_refs": [{"metric_id": "gross_margin", "claimed_value": 50.0, "unit": "percent"}],
                        "source_refs": [{"label": "SEC EDGAR XBRL"}],
                    },
                    {
                        "claim_id": "bad-number",
                        "text": "Gross margin was 99.00%.",
                        "metric_refs": [{"metric_id": "gross_margin", "claimed_value": 99.0, "unit": "percent"}],
                        "source_refs": [{"label": "SEC EDGAR XBRL"}],
                    },
                    {
                        "claim_id": "unsourced-claim",
                        "text": "Management expects doubling next year.",
                        "metric_refs": [],
                        "source_refs": [],
                    },
                ],
            }
        ],
    }

    res = await verification_node(state)  # type: ignore[arg-type]
    audit = res["verification_audit"]
    assert audit["total_claims"] == 3
    assert audit["verified_claims"] == 1
    assert audit["removed_claims"] == 2
    assert audit["passed"] is False

    kept_ids = [c["claim_id"] for c in res["verified_sections"][0]["claims"]]
    assert kept_ids == ["valid-gm"]
