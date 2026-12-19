from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response

from app.db import get_city, get_simulation, list_simulations
from app.services.env_layers import (
    compute_population_layer,
    fetch_air_quality_layer,
    fetch_heat_island_layer,
)
from app.services.report_pdf import generate_simulation_pdf

router = APIRouter(prefix="/api", tags=["env-and-reports"])


@router.get("/city/{city_id}/air-quality")
async def get_air_quality(city_id: str):
    city = await get_city(city_id)
    if not city:
        raise HTTPException(status_code=404, detail="City not found")
    return await fetch_air_quality_layer(city_id, city["lat"], city["lon"], city["radius_km"])


@router.get("/city/{city_id}/heat-island")
async def get_heat_island(city_id: str):
    city = await get_city(city_id)
    if not city:
        raise HTTPException(status_code=404, detail="City not found")
    return await fetch_heat_island_layer(city_id, city["lat"], city["lon"], city["radius_km"])


@router.get("/city/{city_id}/population")
async def get_population(city_id: str, year: int = Query(default=2026, ge=2025, le=2050)):
    city = await get_city(city_id)
    if not city:
        raise HTTPException(status_code=404, detail="City not found")
    return compute_population_layer(city_id, city["lat"], city["lon"], city["radius_km"], year=year)


@router.get("/simulations")
async def get_saved_simulations(city_id: str | None = None):
    return {"simulations": await list_simulations(city_id)}


@router.get("/report/{sim_id}")
async def download_simulation_report(sim_id: str):
    sim = await get_simulation(sim_id)
    if not sim:
        raise HTTPException(status_code=404, detail="Simulation not found")
    city = await get_city(sim["city_id"])
    if not city:
        raise HTTPException(status_code=404, detail="City not found")
    pdf_bytes = generate_simulation_pdf(city, sim)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="citytwin_{sim_id}.pdf"'},
    )


@router.get("/report/city/{city_id}")
async def download_city_baseline_report(city_id: str):
    city = await get_city(city_id)
    if not city:
        raise HTTPException(status_code=404, detail="City not found")
    sims = await list_simulations(city_id)
    latest_sim = sims[0] if sims else None
    pdf_bytes = generate_simulation_pdf(city, latest_sim)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="citytwin_{city["name"]}_report.pdf"'},
    )