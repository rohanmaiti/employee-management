"""Application settings, read from environment variables and the repo-root .env file."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# This file is apps/api/app/core/config.py, so the repo root is four levels up.
# Resolving from __file__ means it works whatever directory you run commands from.
REPO_ROOT = Path(__file__).resolve().parents[4]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=REPO_ROOT / ".env",
        env_file_encoding="utf-8",
        # The .env is shared with the web app and other tools; ignore keys we don't model.
        extra="ignore",
    )

    database_url: str
    session_secret: str
    google_client_id: str = ""
    google_client_secret: str = ""
    web_origin: str = "http://localhost:5173"
    # "production" turns on the Secure flag for the session cookie.
    environment: str = "development"
    # Fernet key that encrypts Aadhaar numbers at rest. Required in production; in
    # development it falls back to a key derived from SESSION_SECRET (see core/aadhaar.py).
    aadhaar_key: str = ""
    # Receipt emails. With no SMTP_HOST the email channel is skipped and, outside
    # production, the receipt is logged instead (see services/notifications.py).
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""
    smtp_starttls: bool = True

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def google_redirect_uri(self) -> str:
        """Google sends the user back here. It is on the web origin, which proxies /api."""
        return f"{self.web_origin}/api/v1/auth/google/callback"


@lru_cache
def get_settings() -> Settings:
    """Build Settings once and reuse it (reading .env on every call would be wasteful)."""
    return Settings()
