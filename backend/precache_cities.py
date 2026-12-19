import asyncio
from app.db import init_db, upsert_city
from app.services.dem_service import get_or_fetch_dem_grid
from app.services.geocoder import geocode_city, slugify_city_id
from app.services.pipeline import generate_city_twin

DEMO_CITIES = ["Vijayawada", "Hyderabad", "Pune", "Kakinada"]


async def main():
    await init_db()
    for name in DEMO_CITIES:
        print(f"=== Pre-caching {name} ===")
        geo = await geocode_city(name)
        cid = slugify_city_id(name, geo["lat"], geo["lon"], 5.0)
        await upsert_city(
            city_id=cid,
            name=name,
            display_name=geo["display_name"],
            lat=geo["lat"],
            lon=geo["lon"],
            radius_km=5.0,
            status="processing",
            progress=5,
            stage="geocoded",
            message="Pre-caching...",
        )
        await generate_city_twin(
            city_id=cid,
            name=name,
            display_name=geo["display_name"],
            lat=geo["lat"],
            lon=geo["lon"],
            radius_km=5.0,
            admin_boundary=geo["boundary_geojson"],
        )
        await get_or_fetch_dem_grid(cid, geo["lat"], geo["lon"], 5.0)
        print(f"Done: {cid}")


if __name__ == "__main__":
    asyncio.run(main())