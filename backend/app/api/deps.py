"""FastAPI dependencies for anonymous session isolation, rate limiting, and AI providers."""

from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import Depends, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.security import (
    generate_session_token,
    generate_workspace_code,
    hash_session_token,
    rate_limiter,
)
from app.db.session import get_db
from app.models.trust import WorkspaceSession
from app.services.ai_provider import AIProvider, GeminiProvider
from app.services.trustbot_service import GeminiTrustBotService, TrustBotBackend


def set_session_cookie(response: Response, token: str, settings: Settings) -> None:
    effective_samesite = (
        "none"
        if settings.session_cookie_secure and settings.session_cookie_samesite == "lax"
        else settings.session_cookie_samesite
    )
    response.set_cookie(
        key=settings.session_cookie_name,
        value=token,
        max_age=settings.session_ttl_hours * 3600,
        httponly=True,
        samesite=effective_samesite,
        secure=settings.session_cookie_secure,
        path="/",
    )


def get_ai_provider(
    settings: Annotated[Settings, Depends(get_settings)],
) -> AIProvider:
    """Return configured AI provider instance."""
    return GeminiProvider(settings)


def get_trustbot_service(
    settings: Annotated[Settings, Depends(get_settings)],
) -> TrustBotBackend:
    """Return configured TrustBot assistant & URL inspector service."""
    return GeminiTrustBotService(settings)


def get_workspace_session(
    request: Request,
    response: Response,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> WorkspaceSession:
    """Resolve or provision an isolated anonymous workspace session via HttpOnly cookie."""
    raw_token = request.cookies.get(settings.session_cookie_name)
    session_obj: WorkspaceSession | None = None

    if raw_token:
        token_hash = hash_session_token(raw_token)
        session_obj = db.scalar(select(WorkspaceSession).where(WorkspaceSession.session_token_hash == token_hash))
        if session_obj is not None:
            ttl_cutoff = datetime.now(UTC) - timedelta(hours=settings.session_ttl_hours)
            last_seen = (
                session_obj.last_seen_at.replace(tzinfo=UTC)
                if session_obj.last_seen_at.tzinfo is None
                else session_obj.last_seen_at
            )
            if last_seen < ttl_cutoff:
                db.delete(session_obj)
                db.commit()
                session_obj = None
            else:
                session_obj.last_seen_at = datetime.now(UTC)
                db.commit()

    if session_obj is None:
        new_token = generate_session_token()
        token_hash = hash_session_token(new_token)
        session_obj = WorkspaceSession(
            session_token_hash=token_hash,
            workspace_code=generate_workspace_code(),
        )
        db.add(session_obj)
        db.commit()
        db.refresh(session_obj)
        set_session_cookie(response, new_token, settings)

    client_host = request.client.host if request.client else "unknown"
    rate_limiter.check(
        key=f"general:{session_obj.id}:{client_host}",
        limit=settings.rate_limit_per_minute,
    )
    return session_obj
