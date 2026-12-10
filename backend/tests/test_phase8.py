from datetime import UTC, datetime

from app.reports.pdf_export import render_report_pdf
from app.reports.service import StructuredResearchReport, _build_structured_payload


def test_structured_report_and_pdf_export():
    verified_report = {
        "ticker": "AAPL",
        "profile": {"name": "Apple Inc.", "cik": "0000320193", "exchange": "Nasdaq"},
        "metrics_bundle": {
            "metrics": [
                {
                    "metric_id": "gross_margin",
                    "label": "Gross Margin",
                    "value": 46.91,
                    "unit": "percent",
                    "status": "ok",
                    "formula": "(gross_profit / revenue) * 100",
                    "fiscal_period": "FY2026 FY",
                }
            ]
        },
        "verification_audit": {
            "passed": True,
            "verified_claims": 2,
            "removed_claims": 0,
        },
        "sections": [
            {
                "section_id": "overview",
                "title": "Company Overview",
                "claims": [
                    {
                        "claim_id": "ov-1",
                        "text": "Apple Inc. (AAPL) is listed on Nasdaq under CIK 0000320193.",
                        "source_refs": [
                            {
                                "label": "SEC EDGAR Submissions",
                                "url": "https://www.sec.gov/edgar/browse/?CIK=0000320193",
                                "filing_type": "SUBMISSIONS",
                            }
                        ],
                    }
                ],
            },
            {
                "section_id": "perf",
                "title": "Historical Performance",
                "claims": [
                    {
                        "claim_id": "perf-1",
                        "text": "Gross margin for FY2026 FY is 46.91%.",
                        "source_refs": [
                            {
                                "label": "SEC EDGAR XBRL",
                                "url": "https://www.sec.gov/edgar/browse/?CIK=0000320193",
                                "filing_type": "XBRL",
                            }
                        ],
                    }
                ],
            },
        ],
    }

    report: StructuredResearchReport = _build_structured_payload(
        report_id="rpt_test123",
        ticker="AAPL",
        agent_run_id="run_test123",
        verified_report=verified_report,
    )
    assert report.company_name == "Apple Inc."
    assert len(report.citations) == 2
    assert report.sections[0].claims[0].citation_indices == [1]

    pdf_bytes = render_report_pdf(report)
    assert pdf_bytes.startswith(b"%PDF-")
    assert len(pdf_bytes) > 1200
    assert datetime.now(UTC).year >= 2026
