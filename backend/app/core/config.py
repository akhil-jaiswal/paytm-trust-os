"""Application configuration and environment validation."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Validated backend settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "Paytm Trust OS"
    app_env: Literal["development", "test", "production"] = "development"
    app_host: str = "0.0.0.0"
    app_port: int = Field(default=8000, ge=1, le=65535)

    database_url: str = Field(
        default="postgresql+psycopg://localhost:5432/paytm_trust_os",
        min_length=10,
    )
    test_database_url: str | None = None
    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:5173", "http://127.0.0.1:5173"])

    ai_provider: Literal["gemini"] = "gemini"
    gemini_api_key: str | None = None
    gemini_model: str = "gemini-3.5-flash-lite"
    ai_timeout_seconds: float = Field(default=25.0, gt=1.0, le=120.0)

    max_request_body_bytes: int = Field(default=262_144, ge=4096, le=2_097_152)
    max_image_upload_bytes: int = Field(default=4_194_304, ge=65_536, le=10_485_760)
    max_multipart_body_bytes: int = Field(default=5_242_880, ge=131_072, le=12_582_912)
    max_analysis_text_chars: int = Field(default=8000, ge=200, le=20000)
    rate_limit_per_minute: int = Field(default=240, ge=20, le=1200)
    ai_rate_limit_per_minute: int = Field(default=15, ge=2, le=120)

    session_cookie_name: str = "trust_os_session"
    session_ttl_hours: int = Field(default=72, ge=1, le=720)
    session_cookie_secure: bool = False
    session_cookie_samesite: Literal["lax", "strict", "none"] = "lax"
    web_risk_api_key: str | None = None

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: object) -> list[str]:
        if isinstance(value, str):
            stripped = value.strip()
            if stripped.startswith("["):
                import json

                parsed = json.loads(stripped)
                if not isinstance(parsed, list):
                    raise ValueError("CORS_ORIGINS JSON must be a list of origins")
                return [str(item).strip() for item in parsed if str(item).strip()]
            return [item.strip() for item in stripped.split(",") if item.strip()]
        if isinstance(value, list):
            return [str(item).strip() for item in value if str(item).strip()]
        raise ValueError("Invalid CORS_ORIGINS format")

    @field_validator("cors_origins")
    @classmethod
    def forbid_wildcard_with_credentials(cls, origins: list[str]) -> list[str]:
        if "*" in origins:
            raise ValueError("Wildcard '*' is disallowed in CORS_ORIGINS when session cookies are enabled.")
        return origins

    @field_validator("test_database_url", "gemini_api_key", "web_risk_api_key", mode="before")
    @classmethod
    def normalize_empty_key(cls, value: object) -> str | None:
        if value is None:
            return None
        text = str(value).strip()
        return text if text else None

    @property
    def ai_configured(self) -> bool:
        return bool(self.gemini_api_key)

    @property
    def reputation_configured(self) -> bool:
        return bool(self.web_risk_api_key)


@lru_cache
def get_settings() -> Settings:
    """Return cached validated Settings instance."""
    return Settings()
