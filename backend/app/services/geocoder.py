import asyncio
import json
import re
import time
import aiosqlite
import httpx
from shapely.geometry import Point, shape, mapping
from shapely.ops import transform
import pyproj

from app.config import settings

_nominatim_lock = asyncio.Lock()
_last_nominatim_call = 0.0


def slugify_city_id(name: str, lat: float, lon: float, radius_km: float) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:32] or "city"
    return f"{slug}_{lat:.2f}_{lon:.2f}_{radius_km:.1f}km".replace("-", "_").replace(".", "p")


def build_study_circle_geojson(lat: float, lon: float, radius_km: float) -> dict:
    local_aeqd = pyproj.CRS.from_proj4(
        f"+proj=aeqd +lat_0={lat} +lon_0={lon} +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs"
    )
    wgs84 = pyproj.CRS("EPSG:4326")
    to_local = pyproj.Transformer.from_crs(wgs84, local_aeqd, always_xy=True).transform
    to_wgs = pyproj.Transformer.from_crs(local_aeqd, wgs84, always_xy=True).transform

    center_local = transform(to_local, Point(lon, lat))
    circle_local = center_local.buffer(radius_km * 1000.0, resolution=32)
    circle_wgs = transform(to_wgs, circle_local)
    return {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"type": "study_area", "radius_km": radius_km},
                "geometry": mapping(circle_wgs),
            }
        ],
    }


async def geocode_city(query: str) -> dict:
    query_norm = " ".join(query.strip().lower().split())

    async with aiosqlite.connect(settings.db_path) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            "SELECT * FROM geocode_cache WHERE query_norm = ?", (query_norm,)
        ) as cur:
            cached = await cur.fetchone()
            if cached:
                return {
                    "display_name": cached["display_name"],
                    "lat": cached["lat"],
                    "lon": cached["lon"],
                    "country": cached["country"],
                    "bbox": json.loads(cached["bbox_json"] or "[]"),
                    "boundary_geojson": json.loads(cached["boundary_geojson"] or "null"),
                    "from_cache": True,
                }

    async with _nominatim_lock:
        global _last_nominatim_call
        elapsed = time.monotonic() - _last_nominatim_call
        if elapsed < 1.05:
            await asyncio.sleep(1.05 - elapsed)

        headers = {
            "User-Agent": settings.nominatim_user_agent,
            "Accept-Language": "en",
        }
        params = {
            "q": query,
            "format": "jsonv2",
            "polygon_geojson": 1,
            "addressdetails": 1,
            "limit": 3,
        }

        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.get(settings.nominatim_url, params=params, headers=headers)
            _last_nominatim_call = time.monotonic()
            resp.raise_for_status()
            results = resp.json()

    if not results:
        raise ValueError(f"Could not find city '{query}'. Try adding country name (e.g. 'Pune, India').")

    best = results[0]
    for item in results:
        if item.get("category") in ("boundary", "place") and item.get("type") in (
            "administrative",
            "city",
            "town",
            "municipality",
        ):
            best = item
            break

    lat = float(best["lat"])
    lon = float(best["lon"])
    display_name = best.get("display_name", query)
    country = (best.get("address") or {}).get("country", "")
    bbox = [float(x) for x in best.get("boundingbox", [])]

    geom = best.get("geojson")
    boundary_fc = None
    if geom and geom.get("type") in ("Polygon", "MultiPolygon"):
        simplified = shape(geom).simplify(0.0005, preserve_topology=True)
        boundary_fc = {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "properties": {"name": display_name, "type": "admin_boundary"},
                    "geometry": mapping(simplified),
                }
            ],
        }

    async with aiosqlite.connect(settings.db_path) as db:
        await db.execute(
            """
            INSERT OR REPLACE INTO geocode_cache
            (query_norm, display_name, lat, lon, country, bbox_json, boundary_geojson)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                query_norm,
                display_name,
                lat,
                lon,
                country,
                json.dumps(bbox),
                json.dumps(boundary_fc),
            ),
        )
        await db.commit()

    return {
        "display_name": display_name,
        "lat": lat,
        "lon": lon,
        "country": country,
        "bbox": bbox,
        "boundary_geojson": boundary_fc,
        "from_cache": False,
    }