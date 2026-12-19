from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    nominatim_user_agent: str = "CityTwin/1.0 (urban-digital-twin; contact@citytwin.local)"
    nominatim_url: str = "https://nominatim.openstreetmap.org/search"
    overpass_urls: list[str] = [
        "https://overpass-api.de/api",
        "https://maps.mail.ru/osm/tools/overpass/api",
        "https://overpass.private.coffee/api",
    ]
    data_cache_dir: Path = Path("../data_cache")
    default_radius_km: float = 5.0
    max_radius_km: float = 10.0
    anthropic_api_key: str = ""
    anthropic_model: str = "claude-sonnet-4-5"
    openaq_api_key: str = ""

    model_config = SettingsConfigDict(env_file=(".env", "../.env"), extra="ignore")

    @property
    def db_path(self) -> Path:
        return self.data_cache_dir / "citytwin.db"

    @property
    def cities_dir(self) -> Path:
        return self.data_cache_dir / "cities"

    @property
    def osmnx_cache_dir(self) -> Path:
        return self.data_cache_dir / "osmnx_cache"


settings = Settings()
settings.data_cache_dir.mkdir(parents=True, exist_ok=True)
settings.cities_dir.mkdir(parents=True, exist_ok=True)
settings.osmnx_cache_dir.mkdir(parents=True, exist_ok=True)