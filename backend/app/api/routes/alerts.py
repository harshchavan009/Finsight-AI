from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_current_user, sanitize_ticker
from app.db.models import AlertRule, Notification, User
from app.db.session import get_db
from app.providers.base import ProviderError
from app.services.alerts import alert_evaluator
from app.services.market_data import market_data_service

router = APIRouter(tags=["alerts"])

AlertType = Literal["price_above", "price_below", "new_filing", "upcoming_earnings"]


class AlertRuleCreate(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=16)
    alert_type: AlertType
    threshold_value: float | None = Field(default=None, gt=0)
    channel_in_app: bool = True
    channel_email: bool = False


class AlertRuleUpdate(BaseModel):
    is_active: bool | None = None
    threshold_value: float | None = Field(default=None, gt=0)
    channel_in_app: bool | None = None
    channel_email: bool | None = None


class AlertRuleDTO(BaseModel):
    id: int
    ticker: str
    alert_type: str
    threshold_value: float | None = None
    channel_in_app: bool
    channel_email: bool
    is_active: bool
    last_evaluated_at: datetime | None = None
    last_triggered_at: datetime | None = None
    created_at: datetime


class NotificationDTO(BaseModel):
    id: int
    alert_rule_id: int | None = None
    ticker: str
    title: str
    message: str
    source: str
    email_status: str
    is_read: bool
    created_at: datetime


class NotificationsListResponse(BaseModel):
    unread_count: int
    items: list[NotificationDTO]


class AlertEvaluateResponse(BaseModel):
    triggered: bool
    detail: str
    notification: NotificationDTO | None = None


def _rule_to_dto(rule: AlertRule) -> AlertRuleDTO:
    return AlertRuleDTO(
        id=rule.id,
        ticker=rule.ticker,
        alert_type=rule.alert_type,
        threshold_value=rule.threshold_value,
        channel_in_app=rule.channel_in_app,
        channel_email=rule.channel_email,
        is_active=rule.is_active,
        last_evaluated_at=rule.last_evaluated_at,
        last_triggered_at=rule.last_triggered_at,
        created_at=rule.created_at,
    )


def _notif_to_dto(n: Notification) -> NotificationDTO:
    return NotificationDTO(
        id=n.id,
        alert_rule_id=n.alert_rule_id,
        ticker=n.ticker,
        title=n.title,
        message=n.message,
        source=n.source,
        email_status=n.email_status,
        is_read=n.is_read,
        created_at=n.created_at,
    )


@router.get("/alerts", response_model=list[AlertRuleDTO])
async def list_alert_rules(
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[AlertRuleDTO]:
    rows = (
        await db.execute(
            select(AlertRule)
            .where(AlertRule.user_id == user.id)
            .order_by(AlertRule.created_at.desc())
        )
    ).scalars().all()
    return [_rule_to_dto(r) for r in rows]


@router.post("/alerts", response_model=AlertRuleDTO, status_code=201)
async def create_alert_rule(
    payload: AlertRuleCreate,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AlertRuleDTO:
    sym = sanitize_ticker(payload.ticker)
    try:
        resolved_sym, _, _ = await market_data_service.sec.resolve_cik(sym, db=db)
    except ProviderError as exc:
        raise HTTPException(status_code=exc.http_status or 404, detail=exc.message) from exc

    if payload.alert_type in ("price_above", "price_below") and payload.threshold_value is None:
        raise HTTPException(
            status_code=400,
            detail="threshold_value is required for price_above and price_below alert rules.",
        )

    rule = AlertRule(
        user_id=user.id,
        ticker=resolved_sym,
        alert_type=payload.alert_type,
        threshold_value=payload.threshold_value,
        channel_in_app=payload.channel_in_app,
        channel_email=payload.channel_email,
        is_active=True,
    )
    db.add(rule)
    await db.commit()
    await db.refresh(rule)
    return _rule_to_dto(rule)


@router.patch("/alerts/{rule_id}", response_model=AlertRuleDTO)
async def update_alert_rule(
    rule_id: int,
    payload: AlertRuleUpdate,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AlertRuleDTO:
    rule = (
        await db.execute(
            select(AlertRule).where(AlertRule.id == rule_id, AlertRule.user_id == user.id)
        )
    ).scalar_one_or_none()
    if rule is None:
        raise HTTPException(status_code=404, detail="Alert rule not found")

    if payload.is_active is not None:
        rule.is_active = payload.is_active
    if payload.threshold_value is not None:
        rule.threshold_value = payload.threshold_value
    if payload.channel_in_app is not None:
        rule.channel_in_app = payload.channel_in_app
    if payload.channel_email is not None:
        rule.channel_email = payload.channel_email

    await db.commit()
    await db.refresh(rule)
    return _rule_to_dto(rule)


@router.delete("/alerts/{rule_id}", status_code=204)
async def delete_alert_rule(
    rule_id: int,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    await db.execute(
        delete(AlertRule).where(AlertRule.id == rule_id, AlertRule.user_id == user.id)
    )
    await db.commit()


@router.post("/alerts/{rule_id}/evaluate", response_model=AlertEvaluateResponse)
async def evaluate_alert_rule_now(
    rule_id: int,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AlertEvaluateResponse:
    rule = (
        await db.execute(
            select(AlertRule).where(AlertRule.id == rule_id, AlertRule.user_id == user.id)
        )
    ).scalar_one_or_none()
    if rule is None:
        raise HTTPException(status_code=404, detail="Alert rule not found")

    triggered, notif, detail = await alert_evaluator.evaluate_rule(rule, db, user=user, manual=True)
    return AlertEvaluateResponse(
        triggered=triggered,
        detail=detail,
        notification=_notif_to_dto(notif) if notif is not None else None,
    )


@router.get("/notifications", response_model=NotificationsListResponse)
async def list_notifications(
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> NotificationsListResponse:
    unread_count = int(
        (
            await db.execute(
                select(func.count(Notification.id)).where(
                    Notification.user_id == user.id, Notification.is_read.is_(False)
                )
            )
        ).scalar_one()
    )
    rows = (
        await db.execute(
            select(Notification)
            .where(Notification.user_id == user.id)
            .order_by(Notification.created_at.desc())
            .limit(40)
        )
    ).scalars().all()
    return NotificationsListResponse(
        unread_count=unread_count,
        items=[_notif_to_dto(n) for n in rows],
    )


@router.post("/notifications/{notification_id}/read", response_model=NotificationDTO)
async def mark_notification_read(
    notification_id: int,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> NotificationDTO:
    row = (
        await db.execute(
            select(Notification).where(
                Notification.id == notification_id, Notification.user_id == user.id
            )
        )
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Notification not found")
    row.is_read = True
    await db.commit()
    await db.refresh(row)
    return _notif_to_dto(row)


@router.post("/notifications/read-all", status_code=204)
async def mark_all_notifications_read(
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    await db.execute(
        update(Notification)
        .where(Notification.user_id == user.id, Notification.is_read.is_(False))
        .values(is_read=True)
    )
    await db.commit()
