from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_user_optional
from app.db.models import User
from app.db.session import get_db
from app.providers.base import ProviderError, TickerNotFoundError
from app.reports.pdf_export import render_report_pdf
from app.reports.service import (
    ReportShareDTO,
    StructuredResearchReport,
    create_report_share,
    generate_research_report,
    get_report_by_id,
    get_report_by_share_token,
    list_all_reports,
    list_company_reports,
    list_report_shares,
    revoke_report_share,
)
from app.services.market_data import market_data_service

router = APIRouter(tags=["reports"])


class CreateReportRequest(BaseModel):
    agent_run_id: str | None = None


@router.get("/reports", response_model=list[StructuredResearchReport])
async def get_reports_library(
    db: Annotated[AsyncSession, Depends(get_db)],
    ticker: str | None = Query(default=None, max_length=16),
) -> list[StructuredResearchReport]:
    return await list_all_reports(db, ticker=ticker)


@router.post(
    "/companies/{ticker}/reports",
    response_model=StructuredResearchReport,
    status_code=201,
)
async def create_company_report(
    ticker: str,
    payload: CreateReportRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    user: Annotated[User | None, Depends(get_current_user_optional)] = None,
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
            resolved,
            db,
            agent_run_id=payload.agent_run_id,
            user_id=user.id if user else None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/companies/{ticker}/reports", response_model=list[StructuredResearchReport])
async def get_company_reports(
    ticker: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[StructuredResearchReport]:
    return await list_company_reports(ticker, db)


@router.get("/reports/shared/{token}", response_model=StructuredResearchReport)
async def get_shared_report(
    token: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> StructuredResearchReport:
    report = await get_report_by_share_token(token, db)
    if report is None:
        raise HTTPException(status_code=404, detail="Shared report link is invalid, expired, or revoked")
    return report


@router.get("/reports/shared/{token}/pdf")
async def download_shared_report_pdf(
    token: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    report = await get_report_by_share_token(token, db)
    if report is None:
        raise HTTPException(status_code=404, detail="Shared report link is invalid, expired, or revoked")
    pdf_bytes = render_report_pdf(report)
    filename = f"FinSight_{report.ticker}_v{report.version}_{report.report_id}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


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
    filename = f"FinSight_{report.ticker}_v{report.version}_{report.report_id}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/reports/{report_id}/share", response_model=ReportShareDTO, status_code=201)
async def create_share_link(
    report_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ReportShareDTO:
    share = await create_report_share(report_id, db)
    if share is None:
        raise HTTPException(status_code=404, detail=f"Report '{report_id}' not found")
    return share


@router.get("/reports/{report_id}/shares", response_model=list[ReportShareDTO])
async def get_share_links(
    report_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[ReportShareDTO]:
    return await list_report_shares(report_id, db)


@router.delete("/reports/{report_id}/shares/{share_id}", status_code=204)
async def revoke_share_link(
    report_id: str,
    share_id: int,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    ok = await revoke_report_share(report_id, share_id, db)
    if not ok:
        raise HTTPException(status_code=404, detail="Share token not found")
