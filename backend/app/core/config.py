from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    environment: Literal["development", "staging", "production"] = "development"
    debug: bool = False
    api_v1_prefix: str = "/api/v1"

    database_url: str = "postgresql+asyncpg://finsight:finsight_dev_change_me@localhost:5432/finsight"
    redis_url: str = "redis://localhost:6379/0"

    sec_edgar_user_agent: str = "FinSightAI/1.0 (research@finsight-ai.local)"
    sec_edgar_rate_limit_rps: float = Field(default=8.0, ge=1.0, le=10.0)

    fmp_api_key: str = ""
    fmp_base_url: str = "https://financialmodelingprep.com/stable"

    alpha_vantage_api_key: str = ""
    fred_api_key: str = ""
    fred_base_url: str = "https://api.stlouisfed.org/fred"

    google_client_id: str = ""
    google_client_secret: str = ""
    google_redirect_uri: str = "http://localhost:8000/api/v1/auth/oauth/google/callback"
    frontend_url: str = "http://localhost:3000"

    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from_email: str = "noreply@finsight-ai.local"

    llm_provider: Literal["gemini", "openai", "anthropic"] = "gemini"
    gemini_api_key: str = ""
    openai_api_key: str = ""
    anthropic_api_key: str = ""

    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    jwt_secret_key: str = "finsight-dev-only-change-before-production"
    session_cookie_name: str = "finsight_session"
    jwt_exp_minutes: int = 480
    api_rate_limit_per_min: int = 300
    llm_rate_limit_per_min: int = 15

    @model_validator(mode="after")
    def validate_production_security(self) -> "Settings":
        if self.environment == "production":
            if self.debug:
                raise ValueError("DEBUG must be false in production")
            if (
                len(self.jwt_secret_key.strip()) < 32
                or "change-before-production" in self.jwt_secret_key
                or "replace-with-strong" in self.jwt_secret_key
            ):
                raise ValueError("JWT_SECRET_KEY must be a strong 32+ char secret in production")
        return self

    @field_validator("sec_edgar_user_agent")
    @classmethod
    def validate_user_agent(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned or "@" not in cleaned:
            raise ValueError(
                "SEC_EDGAR_USER_AGENT must be descriptive and include a contact email per SEC policy"
            )
        return cleaned

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def has_fmp_key(self) -> bool:
        return bool(self.fmp_api_key.strip())

    @property
    def has_alpha_vantage_key(self) -> bool:
        return bool(self.alpha_vantage_api_key.strip())

    @property
    def has_fred_key(self) -> bool:
        return bool(self.fred_api_key.strip())

    @property
    def has_google_oauth(self) -> bool:
        return bool(self.google_client_id.strip() and self.google_client_secret.strip())

    @property
    def has_smtp(self) -> bool:
        return bool(self.smtp_host.strip())

    def has_active_llm_key(self) -> bool:
        mapping = {
            "gemini": self.gemini_api_key,
            "openai": self.openai_api_key,
            "anthropic": self.anthropic_api_key,
        }
        return bool(mapping[self.llm_provider].strip())

    def startup_provider_summary(self) -> dict[str, bool | str]:
        return {
            "sec_edgar_user_agent_configured": bool(self.sec_edgar_user_agent.strip()),
            "fmp_api_key_configured": self.has_fmp_key,
            "alpha_vantage_api_key_configured": self.has_alpha_vantage_key,
            "fred_api_key_configured": self.has_fred_key,
            "llm_provider": self.llm_provider,
            "active_llm_key_configured": self.has_active_llm_key(),
        }

    @staticmethod
    def mask_secret(secret: str) -> str:
        cleaned = secret.strip()
        if not cleaned:
            return "not_configured"
        if len(cleaned) <= 6:
            return "configured (***)"
        return f"configured ({cleaned[:2]}***{cleaned[-2:]})"


@lru_cache
def get_settings() -> Settings:
    return Settings()
