"""TrustBot AI Financial Guardian and SSRF-safe URL assessment endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_trustbot_service, get_workspace_session
from app.core.config import Settings, get_settings
from app.core.security import rate_limiter
from app.db.session import get_db
from app.models.trust import WorkspaceSession
from app.schemas.trust import (
    TrustBotChatRequest,
    TrustBotChatResponse,
    TrustBotStatusResponse,
    UrlCheckRequest,
    UrlCheckResponse,
)
from app.services.ai_provider import AIProviderError
from app.services.incident_context import IncidentContextError
from app.services.trustbot_service import TrustBotBackend

router = APIRouter(prefix="/api/v1/trustbot", tags=["trustbot"])


@router.get("/status", response_model=TrustBotStatusResponse)
def get_trustbot_status(
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> TrustBotStatusResponse:
    """Report TrustBot AI and optional external URL reputation readiness."""
    return TrustBotStatusResponse(
        ai_configured=settings.ai_configured,
        ai_provider=settings.ai_provider,
        ai_model=settings.gemini_model,
        reputation_configured=settings.reputation_configured,
        reputation_provider="google_web_risk" if settings.reputation_configured else "unconfigured",
        workspace_code=session.workspace_code,
    )


@router.post("/chat", response_model=TrustBotChatResponse)
async def trustbot_chat(
    payload: TrustBotChatRequest,
    request: Request,
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    trustbot: Annotated[TrustBotBackend, Depends(get_trustbot_service)],
) -> TrustBotChatResponse:
    """Contextual AI Financial Guardian chat backed by configured Gemini provider."""
    if not payload.consent_ai:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "CONSENT_REQUIRED",
                "message": "Explicit consent is required before sending questions to TrustBot AI.",
            },
        )

    client_host = request.client.host if request.client else "unknown"
    rate_limiter.check(
        key=f"ai:{session.id}:{client_host}",
        limit=settings.ai_rate_limit_per_minute,
    )

    try:
        return await trustbot.chat(payload=payload, session=session, db=db)
    except IncidentContextError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message, "retryable": False},
        ) from exc
    except AIProviderError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message, "retryable": exc.retryable},
        ) from exc


@router.post("/url-check", response_model=UrlCheckResponse)
async def trustbot_url_check(
    payload: UrlCheckRequest,
    request: Request,
    session: Annotated[WorkspaceSession, Depends(get_workspace_session)],
    settings: Annotated[Settings, Depends(get_settings)],
    trustbot: Annotated[TrustBotBackend, Depends(get_trustbot_service)],
) -> UrlCheckResponse:
    """SSRF-safe lexical + optional reputation + AI contextual link safety check."""
    if not payload.consent_ai:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "CONSENT_REQUIRED",
                "message": "Explicit consent is required before running AI URL assessment.",
            },
        )

    client_host = request.client.host if request.client else "unknown"
    rate_limiter.check(
        key=f"ai:{session.id}:{client_host}",
        limit=settings.ai_rate_limit_per_minute,
    )

    try:
        return await trustbot.inspect_url(payload=payload)
    except AIProviderError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail={"code": exc.code, "message": exc.message, "retryable": exc.retryable},
        ) from exc
