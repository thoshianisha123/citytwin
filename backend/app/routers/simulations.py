from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.db import get_city, save_simulation
from app.services.dem_service import fetch_live_weather
from app.services.emergency_router import find_emergency_route
from app.services.flood_sim import run_flood_simulation
from app.services.traffic_sim import run_traffic_simulation

router = APIRouter(prefix="/api", tags=["simulations"])


class FloodSimRequest(BaseModel):
    city_id: str
    rainfall_mm_hr: float = Field(default=60.0, ge=0.0, le=300.0)
    duration_hours: float = Field(default=3.0, ge=0.5, le=48.0)
    river_rise_m: float = Field(default=0.5, ge=0.0, le=5.0)


class TrafficSimRequest(BaseModel):
    city_id: str
    closed_roads: list[str] = Field(default_factory=list)
    vehicle_multiplier: float = Field(default=1.2, ge=0.3, le=3.0)


class EmergencyRouteRequest(BaseModel):
    city_id: str
    from_lat: float
    from_lon: float
    to_type: str = Field(default="hospital")
    avoid_edge_ids: list[str] = Field(default_factory=list)


@router.get("/city/{city_id}/weather")
async def get_city_weather(city_id: str):
    city = await get_city(city_id)
    if not city:
        raise HTTPException(status_code=404, detail="City not found")
    return await fetch_live_weather(city["lat"], city["lon"])


@router.post("/simulate/flood")
async def simulate_flood(payload: FloodSimRequest):
    city = await get_city(payload.city_id)
    if not city or city["status"] != "ready":
        raise HTTPException(status_code=404, detail="City twin not ready")
    res = await run_flood_simulation(
        city_id=payload.city_id,
        lat=city["lat"],
        lon=city["lon"],
        radius_km=city["radius_km"],
        rainfall_mm_hr=payload.rainfall_mm_hr,
        duration_hours=payload.duration_hours,
        river_rise_m=payload.river_rise_m,
    )
    sim_id = await save_simulation(
        payload.city_id,
        "flood",
        f"Flood ({payload.rainfall_mm_hr}mm/hr, {payload.duration_hours}h)",
        res["params"],
        res["metrics"],
    )
    res["sim_id"] = sim_id
    return res


@router.post("/simulate/traffic")
async def simulate_traffic(payload: TrafficSimRequest):
    try:
        res = run_traffic_simulation(
            city_id=payload.city_id,
            closed_edge_ids=payload.closed_roads,
            vehicle_multiplier=payload.vehicle_multiplier,
        )
        sim_id = await save_simulation(
            payload.city_id,
            "traffic",
            f"Traffic ({len(payload.closed_roads)} closed, {payload.vehicle_multiplier}x vol)",
            res["params"],
            res["metrics"],
        )
        res["sim_id"] = sim_id
        return res
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/route/emergency")
def emergency_route(payload: EmergencyRouteRequest):
    try:
        return find_emergency_route(
            city_id=payload.city_id,
            from_lat=payload.from_lat,
            from_lon=payload.from_lon,
            to_type=payload.to_type,
            avoid_edge_ids=payload.avoid_edge_ids,
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))