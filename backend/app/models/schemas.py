from pydantic import BaseModel, Field


class CityCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120, examples=["Pune"])
    radius_km: float = Field(default=5.0, ge=1.0, le=10.0)
    force_refresh: bool = False


class CityCreateResponse(BaseModel):
    city_id: str
    status: str
    cached: bool
    display_name: str
    lat: float
    lon: float
    radius_km: float


class CityStatusResponse(BaseModel):
    city_id: str
    name: str
    display_name: str
    lat: float
    lon: float
    radius_km: float
    status: str
    progress: int
    stage: str
    message: str
    stats: dict
    warnings: list[str]
    error_message: str | None = None