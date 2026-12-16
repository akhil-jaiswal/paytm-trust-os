"""FastAPI application entrypoint for Paytm Trust OS."""

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes_alerts import router as alerts_router
from app.api.routes_analyses import router as analyses_router
from app.api.routes_health import router as health_router
from app.api.routes_reconciliations import router as reconciliations_router
from app.api.routes_resolutions import router as resolutions_router
from app.api.routes_sessions import router as sessions_router
from app.api.routes_trustbot import router as trustbot_router
from app.core.config import get_settings
from app.core.logging import configure_logging
from app.core.security import RequestSizeLimitMiddleware

configure_logging()
settings = get_settings()

app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    description="Paytm Trust OS — AI Fintech Decision Protection Prototype API (MASTER 01)",
)

app.add_middleware(
    RequestSizeLimitMiddleware,
    max_bytes=settings.max_request_body_bytes,
    max_multipart_bytes=settings.max_multipart_body_bytes,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
)


@app.exception_handler(HTTPException)
async def structured_http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
    detail = exc.detail
    if isinstance(detail, dict):
        payload = {"error": detail}
    else:
        payload = {"error": {"code": "HTTP_ERROR", "message": str(detail)}}
    return JSONResponse(status_code=exc.status_code, content=payload, headers=exc.headers)


@app.exception_handler(RequestValidationError)
async def structured_validation_exception_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "Request validation failed.",
                "details": exc.errors(),
            }
        },
    )


app.include_router(health_router)
app.include_router(sessions_router)
app.include_router(analyses_router)
app.include_router(reconciliations_router)
app.include_router(alerts_router)
app.include_router(resolutions_router)
app.include_router(trustbot_router)
