from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.providers.base import ProviderError, TickerNotFoundError
from app.reports.pdf_export import render_report_pdf
from app.reports.service import (
    StructuredResearchReport,
    generate_research_report,
    get_report_by_id,
    list_company_reports,
)
from app.services.market_data import market_data_service

router = APIRouter(tags=["reports"])


class CreateReportRequest(BaseModel):
    agent_run_id: str | None = None


@router.post(
    "/companies/{ticker}/reports",
    response_model=StructuredResearchReport,
    status_code=201,
)
async def create_company_report(
    ticker: str,
    payload: CreateReportRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> StructuredResearchReport:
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

    try:
        return await generate_research_report(
            resolved, db, agent_run_id=payload.agent_run_id
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/companies/{ticker}/reports", response_model=list[StructuredResearchReport])
async def get_company_reports(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[StructuredResearchReport]:
    return await list_company_reports(ticker, db)


@router.get("/reports/{report_id}", response_model=StructuredResearchReport)
async def get_report(
    report_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> StructuredResearchReport:
    report = await get_report_by_id(report_id, db)
    if report is None:
        raise HTTPException(status_code=404, detail=f"Report '{report_id}' not found")
    return report


@router.get("/reports/{report_id}/pdf")
async def download_report_pdf(
    report_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    report = await get_report_by_id(report_id, db)
    if report is None:
        raise HTTPException(status_code=404, detail=f"Report '{report_id}' not found")
    pdf_bytes = render_report_pdf(report)
    filename = f"FinSight_{report.ticker}_{report.report_id}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
