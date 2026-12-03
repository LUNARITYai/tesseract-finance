from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://tf:tf@localhost:5434/tesseract_finance"
    storage_dir: Path = Path("./data/receipts")
    dev_user_email: str = "dev@example.com"


@lru_cache
def get_settings() -> Settings:
    return Settings()
