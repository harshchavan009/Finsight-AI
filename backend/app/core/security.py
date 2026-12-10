import html
import re
from datetime import UTC, datetime, timedelta
from typing import Annotated

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Cookie, Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.models import User
from app.db.session import get_db

_ph = PasswordHasher()
TICKER_RE = re.compile(r"^[A-Z0-9.\-]{1,12}$")


def hash_password(plain_password: str) -> str:
    return _ph.hash(plain_password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return bool(_ph.verify(hashed_password, plain_password))
    except VerifyMismatchError:
        return False


def sanitize_ticker(raw: str) -> str:
    cleaned = raw.strip().upper()
    if not TICKER_RE.match(cleaned):
        raise HTTPException(
            status_code=400,
            detail="Invalid ticker format. Allowed: 1 to 12 alphanumeric, dot, or hyphen characters.",
        )
    return cleaned


def sanitize_plain_text(raw: str) -> str:
    stripped = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", raw)
    return html.escape(stripped.strip(), quote=False)


def create_access_token(user_id: int, email: str, role: str) -> str:
    settings = get_settings()
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "email": email,
        "role": role,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.jwt_exp_minutes)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm="HS256")


def decode_access_token(token: str) -> dict | None:
    settings = get_settings()
    try:
        return jwt.decode(token, settings.jwt_secret_key, algorithms=["HS256"])
    except jwt.PyJWTError:
        return None


async def get_current_user_optional(
    db: Annotated[AsyncSession, Depends(get_db)],
    authorization: Annotated[str | None, Header()] = None,
    finsight_session: Annotated[str | None, Cookie()] = None,
) -> User | None:
    token: str | None = None
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
    elif finsight_session:
        token = finsight_session.strip()

    if not token:
        return None
    claims = decode_access_token(token)
    if not claims or not claims.get("sub"):
        return None

    try:
        uid = int(claims["sub"])
    except ValueError:
        return None

    user = (await db.execute(select(User).where(User.id == uid))).scalar_one_or_none()
    if user is None or not user.is_active:
        return None
    return user


async def get_current_user(
    user: Annotated[User | None, Depends(get_current_user_optional)],
) -> User:
    if user is None:
        raise HTTPException(status_code=401, detail="Authentication required")
    return user


async def require_admin(
    user: Annotated[User, Depends(get_current_user)],
) -> User:
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="Administrator role required")
    return user
