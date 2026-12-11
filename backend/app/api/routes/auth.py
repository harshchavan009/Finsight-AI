import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.security import (
    create_access_token,
    get_current_user,
    get_current_user_optional,
    hash_password,
    verify_password,
)
from app.db.models import User
from app.db.session import get_db
from app.services.email_delivery import deliver_account_email

router = APIRouter(prefix="/auth", tags=["auth"])


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


class AuthCredentials(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)
    password: str = Field(..., min_length=10, max_length=128)


class UserDTO(BaseModel):
    id: int
    email: str
    role: str
    is_active: bool
    is_verified: bool
    oauth_provider: str | None = None
    email_alerts_enabled: bool = True
    in_app_alerts_enabled: bool = True
    created_at: datetime


class AuthResponse(BaseModel):
    user: UserDTO
    access_token: str


class SessionStatusResponse(BaseModel):
    authenticated: bool
    user: UserDTO | None = None


class TokenActionResponse(BaseModel):
    ok: bool
    delivery_mode: str
    message: str
    dev_token: str | None = None


class TokenConfirmRequest(BaseModel):
    token: str = Field(..., min_length=16, max_length=256)


class PasswordResetRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=255)


class PasswordResetConfirmRequest(BaseModel):
    token: str = Field(..., min_length=16, max_length=256)
    new_password: str = Field(..., min_length=10, max_length=128)


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=10, max_length=128)


class GoogleOAuthUrlResponse(BaseModel):
    configured: bool
    authorize_url: str | None = None
    message: str | None = None


def _to_dto(user: User) -> UserDTO:
    return UserDTO(
        id=user.id,
        email=user.email,
        role=user.role,
        is_active=user.is_active,
        is_verified=user.is_verified,
        oauth_provider=user.oauth_provider,
        email_alerts_enabled=user.email_alerts_enabled,
        in_app_alerts_enabled=user.in_app_alerts_enabled,
        created_at=user.created_at,
    )


def _set_session_cookie(response: Response, token: str) -> None:
    settings = get_settings()
    response.set_cookie(
        key=settings.session_cookie_name,
        value=token,
        httponly=True,
        samesite="lax",
        secure=(settings.environment == "production"),
        max_age=settings.jwt_exp_minutes * 60,
        path="/",
    )


@router.post("/register", response_model=AuthResponse, status_code=201)
async def register(
    payload: AuthCredentials,
    response: Response,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AuthResponse:
    email_norm = payload.email.strip().lower()
    if "@" not in email_norm or "." not in email_norm.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Invalid email address")

    existing = (
        await db.execute(select(User).where(User.email == email_norm))
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(status_code=409, detail="Email is already registered")

    total_users = (await db.execute(select(func.count(User.id)))).scalar_one()
    role = "admin" if total_users == 0 else "analyst"

    user = User(
        email=email_norm,
        password_hash=hash_password(payload.password),
        role=role,
        is_active=True,
        is_verified=False,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)

    token = create_access_token(user.id, user.email, user.role)
    _set_session_cookie(response, token)
    return AuthResponse(user=_to_dto(user), access_token=token)


@router.post("/login", response_model=AuthResponse)
async def login(
    payload: AuthCredentials,
    response: Response,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AuthResponse:
    email_norm = payload.email.strip().lower()
    user = (
        await db.execute(select(User).where(User.email == email_norm))
    ).scalar_one_or_none()
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account is disabled")

    token = create_access_token(user.id, user.email, user.role)
    _set_session_cookie(response, token)
    return AuthResponse(user=_to_dto(user), access_token=token)


@router.post("/logout", status_code=204)
async def logout(response: Response) -> None:
    settings = get_settings()
    response.delete_cookie(key=settings.session_cookie_name, path="/")


@router.get("/session", response_model=SessionStatusResponse)
async def session_status(
    user: Annotated[User | None, Depends(get_current_user_optional)],
) -> SessionStatusResponse:
    if user is None:
        return SessionStatusResponse(authenticated=False, user=None)
    return SessionStatusResponse(authenticated=True, user=_to_dto(user))


@router.get("/me", response_model=UserDTO)
async def me(user: Annotated[User, Depends(get_current_user)]) -> UserDTO:
    return _to_dto(user)


@router.post("/verify-email/request", response_model=TokenActionResponse)
async def request_email_verification(
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TokenActionResponse:
    if user.is_verified:
        return TokenActionResponse(
            ok=True,
            delivery_mode="already_verified",
            message="Email address is already verified.",
        )

    raw_token = secrets.token_urlsafe(32)
    user.verification_token_hash = _hash_token(raw_token)
    user.verification_expires_at = datetime.now(UTC) + timedelta(hours=24)
    await db.commit()

    settings = get_settings()
    sent, detail = await deliver_account_email(
        to_email=user.email,
        subject="FinSight AI Email Verification",
        body_text=(
            "Use this verification token inside FinSight AI (/login or /settings) within 24 hours:\n\n"
            f"{raw_token}\n"
        ),
    )
    if sent:
        return TokenActionResponse(
            ok=True,
            delivery_mode="smtp",
            message="Verification token sent via SMTP.",
        )
    return TokenActionResponse(
        ok=True,
        delivery_mode="smtp_not_configured",
        message=detail,
        dev_token=raw_token if settings.environment == "development" else None,
    )


@router.post("/verify-email/confirm", response_model=UserDTO)
async def confirm_email_verification(
    payload: TokenConfirmRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> UserDTO:
    digest = _hash_token(payload.token.strip())
    now = datetime.now(UTC)
    user = (
        await db.execute(select(User).where(User.verification_token_hash == digest))
    ).scalar_one_or_none()
    if user is None or user.verification_expires_at is None or user.verification_expires_at < now:
        raise HTTPException(status_code=400, detail="Verification token is invalid or expired")

    user.is_verified = True
    user.verification_token_hash = None
    user.verification_expires_at = None
    await db.commit()
    await db.refresh(user)
    return _to_dto(user)


@router.post("/password-reset/request", response_model=TokenActionResponse)
async def request_password_reset(
    payload: PasswordResetRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TokenActionResponse:
    email_norm = payload.email.strip().lower()
    user = (
        await db.execute(select(User).where(User.email == email_norm))
    ).scalar_one_or_none()

    settings = get_settings()
    if user is None:
        return TokenActionResponse(
            ok=True,
            delivery_mode="accepted",
            message="If an account matches that email, a password reset token has been generated.",
        )

    raw_token = secrets.token_urlsafe(32)
    user.reset_token_hash = _hash_token(raw_token)
    user.reset_expires_at = datetime.now(UTC) + timedelta(minutes=30)
    await db.commit()

    sent, detail = await deliver_account_email(
        to_email=user.email,
        subject="FinSight AI Password Reset",
        body_text=(
            "Use this password reset token inside FinSight AI within 30 minutes:\n\n"
            f"{raw_token}\n"
        ),
    )
    if sent:
        return TokenActionResponse(
            ok=True,
            delivery_mode="smtp",
            message="Password reset token sent via SMTP.",
        )
    return TokenActionResponse(
        ok=True,
        delivery_mode="smtp_not_configured",
        message=detail,
        dev_token=raw_token if settings.environment == "development" else None,
    )


@router.post("/password-reset/confirm", response_model=TokenActionResponse)
async def confirm_password_reset(
    payload: PasswordResetConfirmRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TokenActionResponse:
    digest = _hash_token(payload.token.strip())
    now = datetime.now(UTC)
    user = (
        await db.execute(select(User).where(User.reset_token_hash == digest))
    ).scalar_one_or_none()
    if user is None or user.reset_expires_at is None or user.reset_expires_at < now:
        raise HTTPException(status_code=400, detail="Password reset token is invalid or expired")

    user.password_hash = hash_password(payload.new_password)
    user.reset_token_hash = None
    user.reset_expires_at = None
    await db.commit()
    return TokenActionResponse(
        ok=True,
        delivery_mode="completed",
        message="Password updated successfully. You may now sign in.",
    )


@router.get("/oauth/google/url", response_model=GoogleOAuthUrlResponse)
async def google_oauth_url() -> GoogleOAuthUrlResponse:
    settings = get_settings()
    if not settings.has_google_oauth:
        return GoogleOAuthUrlResponse(
            configured=False,
            authorize_url=None,
            message="Google OAuth2 is unavailable: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not configured.",
        )

    now = datetime.now(UTC)
    state_token = jwt.encode(
        {
            "typ": "google_oauth_state",
            "nonce": secrets.token_urlsafe(12),
            "exp": int((now + timedelta(minutes=10)).timestamp()),
        },
        settings.jwt_secret_key,
        algorithm="HS256",
    )
    query = urlencode(
        {
            "client_id": settings.google_client_id.strip(),
            "redirect_uri": settings.google_redirect_uri.strip(),
            "response_type": "code",
            "scope": "openid email profile",
            "state": state_token,
            "prompt": "select_account",
        }
    )
    return GoogleOAuthUrlResponse(
        configured=True,
        authorize_url=f"https://accounts.google.com/o/oauth2/v2/auth?{query}",
    )


@router.get("/oauth/google/callback")
async def google_oauth_callback(
    code: Annotated[str, Query(min_length=4)],
    state: Annotated[str, Query(min_length=10)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> RedirectResponse:
    settings = get_settings()
    if not settings.has_google_oauth:
        raise HTTPException(
            status_code=501,
            detail="Google OAuth2 is unavailable: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not configured.",
        )

    try:
        decoded = jwt.decode(state, settings.jwt_secret_key, algorithms=["HS256"])
        if decoded.get("typ") != "google_oauth_state":
            raise HTTPException(status_code=400, detail="Invalid OAuth state")
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=400, detail="Invalid or expired OAuth state") from exc

    async with httpx.AsyncClient(timeout=12.0) as client:
        token_resp = await client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": settings.google_client_id.strip(),
                "client_secret": settings.google_client_secret.strip(),
                "redirect_uri": settings.google_redirect_uri.strip(),
                "grant_type": "authorization_code",
            },
        )
        if token_resp.status_code != 200:
            raise HTTPException(status_code=401, detail="Google token exchange failed")
        access_token = token_resp.json().get("access_token")
        if not access_token:
            raise HTTPException(status_code=401, detail="Missing Google access token")

        info_resp = await client.get(
            "https://openidconnect.googleapis.com/v1/userinfo",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if info_resp.status_code != 200:
            raise HTTPException(status_code=401, detail="Failed to retrieve Google userinfo")
        info = info_resp.json()

    email_norm = str(info.get("email") or "").strip().lower()
    sub = str(info.get("sub") or "").strip()
    if not email_norm or not sub:
        raise HTTPException(status_code=400, detail="Google profile missing verified email")

    user = (
        await db.execute(select(User).where(User.email == email_norm))
    ).scalar_one_or_none()
    if user is None:
        total_users = (await db.execute(select(func.count(User.id)))).scalar_one()
        role = "admin" if total_users == 0 else "analyst"
        user = User(
            email=email_norm,
            password_hash=hash_password(secrets.token_urlsafe(32)),
            role=role,
            is_active=True,
            is_verified=bool(info.get("email_verified", True)),
            oauth_provider="google",
            oauth_subject=sub,
        )
        db.add(user)
    else:
        user.oauth_provider = "google"
        user.oauth_subject = sub
        if info.get("email_verified", True):
            user.is_verified = True
    await db.commit()
    await db.refresh(user)

    session_jwt = create_access_token(user.id, user.email, user.role)
    redirect = RedirectResponse(url=f"{settings.frontend_url.rstrip('/')}/watchlists")
    _set_session_cookie(redirect, session_jwt)
    return redirect


@router.post("/password-change", status_code=204)
async def change_password(
    payload: PasswordChangeRequest,
    user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    user.password_hash = hash_password(payload.new_password)
    await db.commit()
