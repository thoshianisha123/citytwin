import json
from app.config import settings
from app.db import update_city_progress
from app.services.geocoder import build_study_circle_geojson
from app.services.osm_fetcher import fetch_buildings_async, fetch_core_osm_async


async def generate_city_twin(
    city_id: str,
    name: str,
    display_name: str,
    lat: float,
    lon: float,
    radius_km: float,
    admin_boundary: dict | None,
) -> None:
    city_dir = settings.cities_dir / city_id
    city_dir.mkdir(parents=True, exist_ok=True)
    radius_m = int(radius_km * 1000)

    try:
        await update_city_progress(
            city_id,
            status="processing",
            progress=15,
            stage="boundary",
            message=f"Locked coordinates for {display_name}. Generating {radius_km} km study area...",
        )
        study_circle = build_study_circle_geojson(lat, lon, radius_km)
        (city_dir / "boundary.geojson").write_text(
            json.dumps(admin_boundary or study_circle), encoding="utf-8"
        )
        (city_dir / "study_circle.geojson").write_text(
            json.dumps(study_circle), encoding="utf-8"
        )

        await update_city_progress(
            city_id,
            progress=40,
            stage="roads",
            message="Fetching roads, hospitals, schools & water bodies...",
        )
        core_stats = await fetch_core_osm_async(lat, lon, radius_m, city_dir)

        await update_city_progress(
            city_id,
            progress=75,
            stage="buildings",
            message="Fetching 3D building footprints & heights...",
        )
        bldg_stats = await fetch_buildings_async(lat, lon, radius_m, city_dir)

        stats = {**core_stats, **bldg_stats}
        warnings = []
        if stats["buildings_count"] < 50:
            warnings.append(
                f"Limited OpenStreetMap building footprint coverage ({stats['buildings_count']} found). "
                "3D extrusion may appear sparse."
            )
        if stats["road_segments"] < 20:
            warnings.append(
                "Limited OpenStreetMap road coverage detected in this radius."
            )
        if stats["facilities_count"] == 0:
            warnings.append(
                "No hospitals, schools, or emergency facilities tagged in OpenStreetMap for this radius."
            )

        await update_city_progress(
            city_id,
            status="ready",
            progress=100,
            stage="ready",
            message="3D Digital Twin ready.",
            stats=stats,
            warnings=warnings,
        )
    except Exception as exc:
        await update_city_progress(
            city_id,
            status="failed",
            progress=100,
            stage="error",
            message="Failed to build city digital twin.",
            error_message=str(exc),
        )