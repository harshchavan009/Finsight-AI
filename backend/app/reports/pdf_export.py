from io import BytesIO
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.reports.service import ReportMetricRow, StructuredResearchReport


def _format_metric(m: ReportMetricRow) -> str:
    if m.value is None or m.status != "ok":
        return f"n/a ({m.status})"
    if m.unit == "percent":
        return f"{m.value:.2f}%"
    if m.unit == "multiple":
        return f"{m.value:.2f}x"
    if m.unit == "ratio":
        return f"{m.value:.2f}"
    if abs(m.value) >= 1e9:
        return f"${m.value / 1e9:.2f}B"
    if abs(m.value) >= 1e6:
        return f"${m.value / 1e6:.2f}M"
    return f"${m.value:,.2f}"


def render_report_pdf(report: StructuredResearchReport) -> bytes:
    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=LETTER,
        leftMargin=0.65 * inch,
        rightMargin=0.65 * inch,
        topMargin=0.65 * inch,
        bottomMargin=0.65 * inch,
        title=report.title,
        author="FinSight AI",
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "FinSightTitle",
        parent=styles["Heading1"],
        fontSize=16,
        leading=20,
        textColor=colors.HexColor("#0F172A"),
        spaceAfter=4,
    )
    subtitle_style = ParagraphStyle(
        "FinSightSubtitle",
        parent=styles["Normal"],
        fontSize=8.5,
        leading=12,
        textColor=colors.HexColor("#475569"),
        spaceAfter=12,
    )
    h2_style = ParagraphStyle(
        "FinSightH2",
        parent=styles["Heading2"],
        fontSize=11,
        leading=14,
        textColor=colors.HexColor("#1E293B"),
        spaceBefore=12,
        spaceAfter=6,
    )
    body_style = ParagraphStyle(
        "FinSightBody",
        parent=styles["Normal"],
        fontSize=9,
        leading=13,
        textColor=colors.HexColor("#0F172A"),
        spaceAfter=5,
    )
    cite_style = ParagraphStyle(
        "FinSightCite",
        parent=styles["Normal"],
        fontSize=8,
        leading=11,
        textColor=colors.HexColor("#334155"),
        spaceAfter=4,
    )
    disclaimer_style = ParagraphStyle(
        "FinSightDisclaimer",
        parent=styles["Normal"],
        fontSize=7.5,
        leading=10,
        textColor=colors.HexColor("#64748B"),
        spaceBefore=14,
    )

    story = []

    story.append(Paragraph(escape(report.title), title_style))
    meta_line = (
        f"FinSight AI | Ticker: {escape(report.ticker)} | "
        f"CIK: {escape(report.cik or 'n/a')} | "
        f"Exchange: {escape(report.exchange or 'US')} | "
        f"Generated: {report.generated_at.strftime('%Y-%m-%d %H:%M UTC')} | "
        f"Verified Claims: {report.verified_claims_count} (Removed: {report.removed_claims_count})"
    )
    story.append(Paragraph(meta_line, subtitle_style))

    # Verified Deterministic Metrics Table
    if report.metrics:
        story.append(Paragraph("Verified Deterministic Financial Metrics", h2_style))
        table_data = [["Metric", "Value", "Period", "Status"]]
        for m in report.metrics:
            table_data.append(
                [
                    m.label,
                    _format_metric(m),
                    m.fiscal_period or "Annual",
                    m.status,
                ]
            )
        t = Table(table_data, colWidths=[2.7 * inch, 1.4 * inch, 1.5 * inch, 1.4 * inch])
        t.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F1F5F9")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 8),
                    ("ALIGN", (1, 0), (1, -1), "RIGHT"),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(t)
        story.append(Spacer(1, 8))

    # Structured Narrative Sections
    for sec in report.sections:
        story.append(Paragraph(escape(sec.title), h2_style))
        if not sec.claims:
            story.append(Paragraph("No verified claims available for this section.", body_style))
            continue
        for claim in sec.claims:
            cites_str = " ".join(f"[{idx}]" for idx in claim.citation_indices)
            line = f"{escape(claim.text)} {escape(cites_str)}".strip()
            story.append(Paragraph(line, body_style))

    # Citations Appendix
    if report.citations:
        story.append(Paragraph("Sources & Citations", h2_style))
        for cit in report.citations:
            url_part = f" | {escape(cit.url)}" if cit.url else ""
            acc_part = f" | Acc: {escape(cit.accession_number)}" if cit.accession_number else ""
            story.append(
                Paragraph(
                    f"[{cit.index}] {escape(cit.label)}{acc_part}{url_part}",
                    cite_style,
                )
            )

    story.append(Paragraph(escape(report.disclaimer), disclaimer_style))

    doc.build(story)
    return buffer.getvalue()
