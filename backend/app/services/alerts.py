import asyncio
import contextlib
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AlertRule, Notification, User
from app.db.session import AsyncSessionLocal
from app.providers.base import ProviderError
from app.services.email_delivery import deliver_account_email
from app.services.market_data import market_data_service


class AlertEvaluatorService:
    """Evaluates persisted user alert rules against live SEC EDGAR & quote/earnings feeds."""

    def __init__(self, poll_interval_seconds: int = 60) -> None:
        self.poll_interval_seconds = poll_interval_seconds
        self._task: asyncio.Task[None] | None = None
        self._stop_event = asyncio.Event()
        self.last_cycle_at: datetime | None = None
        self.last_cycle_evaluated: int = 0
        self.last_cycle_triggered: int = 0

    async def evaluate_rule(
        self,
        rule: AlertRule,
        db: AsyncSession,
        user: User | None = None,
        *,
        manual: bool = False,
    ) -> tuple[bool, Notification | None, str]:
        now = datetime.now(UTC)
        rule.last_evaluated_at = now

        if user is None:
            user = (await db.execute(select(User).where(User.id == rule.user_id))).scalar_one_or_none()

        triggered = False
        title = ""
        message = ""
        source = ""
        detail = ""

        if rule.alert_type in ("price_above", "price_below"):
            threshold = rule.threshold_value
            if threshold is None or threshold <= 0:
                await db.commit()
                return False, None, "Price threshold must be positive."
            quote, notice = await market_data_service.get_quote_with_notice(rule.ticker)
            if quote is None:
                await db.commit()
                reason = notice.message if notice else "Live quote provider unavailable."
                return False, None, reason
            source = f"{quote.provenance.source} ({'delayed' if quote.provenance.is_delayed else 'real-time'})"
            if rule.alert_type == "price_above" and quote.price >= threshold:
                triggered = True
                title = f"{rule.ticker} Price >= ${threshold:,.2f}"
                message = (
                    f"{rule.ticker} traded at ${quote.price:,.2f} (threshold >= ${threshold:,.2f}) "
                    f"as of {quote.provenance.as_of.isoformat()}."
                )
            elif rule.alert_type == "price_below" and quote.price <= threshold:
                triggered = True
                title = f"{rule.ticker} Price <= ${threshold:,.2f}"
                message = (
                    f"{rule.ticker} traded at ${quote.price:,.2f} (threshold <= ${threshold:,.2f}) "
                    f"as of {quote.provenance.as_of.isoformat()}."
                )
            else:
                detail = (
                    f"Condition not met: {rule.ticker} is ${quote.price:,.2f} "
                    f"(rule {rule.alert_type} ${threshold:,.2f})."
                )

        elif rule.alert_type == "new_filing":
            try:
                filings = await market_data_service.sec.get_filings(
                    rule.ticker, forms={"10-K", "10-Q", "8-K"}, limit=5, db=db
                )
            except ProviderError as exc:
                await db.commit()
                return False, None, f"SEC EDGAR unavailable: {exc.message}"
            if not filings:
                await db.commit()
                return False, None, f"No 10-K, 10-Q, or 8-K filings found on SEC EDGAR for {rule.ticker}."

            latest = filings[0]
            try:
                filing_dt = datetime.fromisoformat(latest.filing_date).replace(tzinfo=UTC)
            except ValueError:
                filing_dt = now

            last_trig = rule.last_triggered_at
            is_fresh = last_trig is None or filing_dt > last_trig
            within_window = manual or (now - filing_dt) <= timedelta(days=30)
            source = f"SEC EDGAR ({latest.form})"
            if is_fresh and within_window:
                triggered = True
                title = f"{rule.ticker} {latest.form} Filing ({latest.filing_date})"
                message = (
                    f"Latest SEC EDGAR {latest.form} filing dated {latest.filing_date} "
                    f"(Accession {latest.accession_number}). Source: {latest.sec_url}"
                )
            else:
                detail = (
                    f"No unseen filing since {last_trig.isoformat() if last_trig else 'window start'}; "
                    f"latest {latest.form} dated {latest.filing_date}."
                )

        elif rule.alert_type == "upcoming_earnings":
            if market_data_service.fmp.settings.has_fmp_key:
                try:
                    today = now.date()
                    events = await market_data_service.fmp.get_earnings_calendar(
                        from_date=today.isoformat(),
                        to_date=(today + timedelta(days=30)).isoformat(),
                    )
                    matching = [e for e in events if e.ticker.upper() == rule.ticker.upper()]
                    if matching:
                        ev = matching[0]
                        source = "FMP Earnings Calendar"
                        if rule.last_triggered_at is None or manual:
                            triggered = True
                            title = f"{rule.ticker} Upcoming Earnings ({ev.report_date})"
                            message = (
                                f"Scheduled report date {ev.report_date} for {rule.ticker} "
                                f"({ev.fiscal_period}). EPS est: {ev.eps_estimate if ev.eps_estimate is not None else 'n/a'}."
                            )
                        else:
                            detail = f"Already notified for {rule.ticker} earnings on {ev.report_date}."
                    else:
                        detail = f"No earnings date scheduled within 30 days on FMP for {rule.ticker}."
                except ProviderError as exc:
                    await db.commit()
                    return False, None, f"FMP earnings calendar error: {exc.message}"
            else:
                await db.commit()
                return (
                    False,
                    None,
                    "FMP_API_KEY is not configured; upcoming earnings dates require FMP earnings calendar access.",
                )
        else:
            await db.commit()
            return False, None, f"Unsupported alert type: {rule.alert_type}"

        if not triggered:
            await db.commit()
            return False, None, detail

        email_status = "skipped"
        if rule.channel_email and user is not None:
            if not user.email_alerts_enabled:
                email_status = "disabled_by_user_preference"
            else:
                sent, email_msg = await deliver_account_email(
                    to_email=user.email,
                    subject=f"[FinSight AI Alert] {title}",
                    body_text=f"{title}\n\n{message}\n\nSource: {source}\n",
                )
                email_status = "delivered" if sent else f"not_sent: {email_msg}"

        notif: Notification | None = None
        if rule.channel_in_app and (user is None or user.in_app_alerts_enabled):
            notif = Notification(
                user_id=rule.user_id,
                alert_rule_id=rule.id,
                ticker=rule.ticker,
                title=title,
                message=message,
                source=source or "FinSight Alerts Engine",
                email_status=email_status,
                is_read=False,
            )
            db.add(notif)

        rule.last_triggered_at = now
        await db.commit()
        if notif is not None:
            await db.refresh(notif)
        return True, notif, f"Alert triggered ({source}). Email status: {email_status}."

    async def evaluate_all_active(self) -> tuple[int, int]:
        evaluated = 0
        triggered = 0
        async with AsyncSessionLocal() as db:
            rules = (
                await db.execute(select(AlertRule).where(AlertRule.is_active.is_(True)))
            ).scalars().all()
            for rule in rules:
                evaluated += 1
                try:
                    did_trigger, _, _ = await self.evaluate_rule(rule, db)
                    if did_trigger:
                        triggered += 1
                except Exception:
                    continue
        self.last_cycle_at = datetime.now(UTC)
        self.last_cycle_evaluated = evaluated
        self.last_cycle_triggered = triggered
        return evaluated, triggered

    async def _scheduler_loop(self) -> None:
        while not self._stop_event.is_set():
            with contextlib.suppress(Exception):
                await self.evaluate_all_active()
            try:
                await asyncio.wait_for(
                    self._stop_event.wait(), timeout=float(self.poll_interval_seconds)
                )
            except TimeoutError:
                continue

    def start(self) -> None:
        if self._task is None or self._task.done():
            self._stop_event.clear()
            self._task = asyncio.create_task(self._scheduler_loop())

    async def stop(self) -> None:
        self._stop_event.set()
        if self._task is not None and not self._task.done():
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task


alert_evaluator = AlertEvaluatorService()
