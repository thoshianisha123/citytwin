import asyncio
import json
from fastapi import APIRouter, BackgroundTasks, HTTPException, Request
from fastapi.responses import StreamingResponse

from app.config import settings
from app.db import get_city, list_cities, upsert_city
from app.models.schemas import CityCreateRequest, CityCreateResponse, CityStatusResponse
from app.services.geocoder import geocode_city, slugify_city_id
from app.services.pipeline import generate_city_twin

router = APIRouter(prefix="/api", tags=["cities"])


@router.get("/cities")
async def get_cached_cities():
    return {"cities": await list_cities()}


@router.post("/city", response_model=CityCreateResponse)
async def create_or_load_city(payload: CityCreateRequest, background_tasks: BackgroundTasks):
    try:
        geo = await geocode_city(payload.name)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Geocoding error: {exc}")

    city_id = slugify_city_id(payload.name, geo["lat"], geo["lon"], payload.radius_km)
    existing = await get_city(city_id)

    if existing and existing["status"] == "ready" and not payload.force_refresh:
        return CityCreateResponse(
            city_id=city_id,
            status="ready",
            cached=True,
            display_name=existing["display_name"],
            lat=existing["lat"],
            lon=existing["lon"],
            radius_km=existing["radius_km"],
        )

    await upsert_city(
        city_id=city_id,
        name=payload.name.strip(),
        display_name=geo["display_name"],
        lat=geo["lat"],
        lon=geo["lon"],
        radius_km=payload.radius_km,
        status="processing",
        progress=5,
        stage="geocoded",
        message=f"Geocoded {geo['display_name']}. Starting pipeline...",
    )

    background_tasks.add_task(
        generate_city_twin,
        city_id=city_id,
        name=payload.name.strip(),
        display_name=geo["display_name"],
        lat=geo["lat"],
        lon=geo["lon"],
        radius_km=payload.radius_km,
        admin_boundary=geo["boundary_geojson"],
    )

    return CityCreateResponse(
        city_id=city_id,
        status="processing",
        cached=False,
        display_name=geo["display_name"],
        lat=geo["lat"],
        lon=geo["lon"],
        radius_km=payload.radius_km,
    )


@router.get("/city/{city_id}/status", response_model=CityStatusResponse)
async def get_city_status(city_id: str):
    city = await get_city(city_id)
    if not city:
        raise HTTPException(status_code=404, detail="City not found")
    return city


@router.get("/city/{city_id}/stream")
async def stream_city_status(city_id: str, request: Request):
    city = await get_city(city_id)
    if not city:
        raise HTTPException(status_code=404, detail="City not found")

    async def event_generator():
        last_payload = None
        while True:
            if await request.is_disconnected():
                break
            current = await get_city(city_id)
            if not current:
                break
            encoded = json.dumps(current)
            if encoded != last_payload:
                yield f"data: {encoded}\n\n"
                last_payload = encoded
            if current["status"] in ("ready", "failed"):
                break
            await asyncio.sleep(0.6)

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@router.get("/city/{city_id}/data")
async def get_city_data(city_id: str):
    city = await get_city(city_id)
    if not city:
        raise HTTPException(status_code=404, detail="City not found")
    if city["status"] != "ready":
        raise HTTPException(status_code=409, detail=f"City twin is currently '{city['status']}'")

    city_dir = settings.cities_dir / city_id

    def _read(fname: str) -> dict:
        p = city_dir / fname
        if p.exists():
            return json.loads(p.read_text(encoding="utf-8"))
        return {"type": "FeatureCollection", "features": []}

    return {
        "city": city,
        "study_circle": _read("study_circle.geojson"),
        "boundary": _read("boundary.geojson"),
        "buildings": _read("buildings.geojson"),
        "roads": _read("roads.geojson"),
        "water": _read("water.geojson"),
        "facilities": _read("facilities.geojson"),
    }