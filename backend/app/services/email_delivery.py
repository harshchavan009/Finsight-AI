import asyncio
import smtplib
from email.message import EmailMessage

from app.core.config import get_settings


def _send_smtp_sync(to_email: str, subject: str, body_text: str) -> None:
    settings = get_settings()
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = settings.smtp_from_email
    msg["To"] = to_email
    msg.set_content(body_text)

    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as server:
        server.ehlo()
        if settings.smtp_port in (587, 465):
            server.starttls()
            server.ehlo()
        if settings.smtp_user.strip():
            server.login(settings.smtp_user.strip(), settings.smtp_password)
        server.send_message(msg)


async def deliver_account_email(
    *,
    to_email: str,
    subject: str,
    body_text: str,
) -> tuple[bool, str]:
    settings = get_settings()
    if not settings.has_smtp:
        return (
            False,
            "SMTP_HOST is not configured; outbound email was not sent.",
        )
    try:
        await asyncio.to_thread(_send_smtp_sync, to_email, subject, body_text)
        return True, "Delivered via configured SMTP server."
    except Exception as exc:
        return False, f"SMTP delivery failed: {exc}"
