import json
import math
import httpx

from app.config import settings

OPEN_METEO_AQ_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
PLANETARY_STAC_URL = "https://planetarycomputer.microsoft.com/api/stac/v1/search"


def _bbox(lat: float, lon: float, radius_km: float) -> tuple[float, float, float, float]:
    r_m = radius_km * 1000.0
    d_lat = r_m / 111320.0
    d_lon = r_m / (111320.0 * max(math.cos(math.radians(lat)), 0.1))
    return (lat - d_lat, lon - d_lon, lat + d_lat, lon + d_lon)


async def fetch_air_quality_layer(city_id: str, lat: float, lon: float, radius_km: float) -> dict:
    city_dir = settings.cities_dir / city_id
    params = {
        "latitude": round(lat, 4),
        "longitude": round(lon, 4),
        "current": "pm10,pm2_5,nitrogen_dioxide,us_aqi,european_aqi",
    }
    current = {"pm2_5": 28.0, "pm10": 52.0, "nitrogen_dioxide": 18.0, "us_aqi": 84}
    source = "Open-Meteo Air Quality"

    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.get(OPEN_METEO_AQ_URL, params=params)
            resp.raise_for_status()
            cur = resp.json().get("current") or {}
            if cur:
                current = {
                    "pm2_5": cur.get("pm2_5") or 28.0,
                    "pm10": cur.get("pm10") or 52.0,
                    "nitrogen_dioxide": cur.get("nitrogen_dioxide") or 18.0,
                    "us_aqi": cur.get("us_aqi") or 80,
                }
    except Exception:
        source = "Estimated Urban Baseline"

    south, west, north, east = _bbox(lat, lon, radius_km)
    n = 18
    d_lat = (north - south) / n
    d_lon = (east - west) / n
    road_counts = [[0] * n for _ in range(n)]

    roads_path = city_dir / "roads.geojson"
    if roads_path.exists():
        roads_fc = json.loads(roads_path.read_text(encoding="utf-8"))
        for feat in roads_fc.get("features", []):
            props = feat.get("properties") or {}
            weight = 3 if props.get("highway") in ("motorway", "trunk", "primary") else 1
            coords = (feat.get("geometry") or {}).get("coordinates", [])
            if not coords:
                continue
            mid = coords[len(coords) // 2]
            c = int((mid[0] - west) / d_lon)
            r = int((mid[1] - south) / d_lat)
            if 0 <= r < n and 0 <= c < n:
                road_counts[r][c] += weight

    base_aqi = float(current["us_aqi"] or 80)
    features = []
    for r in range(n):
        for c in range(n):
            traffic_boost = min(road_counts[r][c] * 1.4, 55.0)
            if traffic_boost < 3.0:
                continue
            local_aqi = round(base_aqi + traffic_boost, 1)
            x0, x1 = west + c * d_lon, west + (c + 1) * d_lon
            y0, y1 = south + r * d_lat, south + (r + 1) * d_lat
            features.append(
                {
                    "type": "Feature",
                    "properties": {"aqi": local_aqi, "pm2_5": round(float(current["pm2_5"]) * (1 + traffic_boost / 120.0), 1)},
                    "geometry": {"type": "Polygon", "coordinates": [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]},
                }
            )

    return {
        "city_id": city_id,
        "source": source,
        "current": current,
        "aq_geojson": {"type": "FeatureCollection", "features": features},
    }


async def fetch_heat_island_layer(city_id: str, lat: float, lon: float, radius_km: float) -> dict:
    city_dir = settings.cities_dir / city_id
    south, west, north, east = _bbox(lat, lon, radius_km)

    satellite_scene = None
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(
                PLANETARY_STAC_URL,
                json={
                    "collections": ["sentinel-2-l2a"],
                    "bbox": [west, south, east, north],
                    "limit": 1,
                    "query": {"eo:cloud_cover": {"lt": 30}},
                },
            )
            if resp.status_code == 200:
                feats = resp.json().get("features") or []
                if feats:
                    satellite_scene = {
                        "id": feats[0].get("id"),
                        "datetime": (feats[0].get("properties") or {}).get("datetime"),
                        "cloud_cover": (feats[0].get("properties") or {}).get("eo:cloud_cover"),
                    }
    except Exception:
        pass

    base_temp = 31.0
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            r = await client.get(
                "https://api.open-meteo.com/v1/forecast",
                params={"latitude": round(lat, 4), "longitude": round(lon, 4), "current": "temperature_2m"},
            )
            if r.status_code == 200:
                t = (r.json().get("current") or {}).get("temperature_2m")
                if t is not None:
                    base_temp = float(t)
    except Exception:
        pass

    n = 20
    d_lat = (north - south) / n
    d_lon = (east - west) / n
    bldg_density = [[0] * n for _ in range(n)]
    water_cool = [[0] * n for _ in range(n)]

    bldg_path = city_dir / "buildings.geojson"
    if bldg_path.exists():
        for feat in json.loads(bldg_path.read_text(encoding="utf-8")).get("features", []):
            ring = (feat.get("geometry") or {}).get("coordinates", [[]])[0]
            if not ring:
                continue
            c = int((ring[0][0] - west) / d_lon)
            r = int((ring[0][1] - south) / d_lat)
            if 0 <= r < n and 0 <= c < n:
                bldg_density[r][c] += 1

    water_path = city_dir / "water.geojson"
    if water_path.exists():
        for feat in json.loads(water_path.read_text(encoding="utf-8")).get("features", []):
            geom = feat.get("geometry") or {}
            pts = geom.get("coordinates", [])
            if geom.get("type") == "Polygon" and pts:
                pts = pts[0]
            for pt in pts[:5]:
                c = int((pt[0] - west) / d_lon)
                r = int((pt[1] - south) / d_lat)
                if 0 <= r < n and 0 <= c < n:
                    water_cool[r][c] = 1

    features = []
    temps = []
    ndvis = []
    for r in range(n):
        for c in range(n):
            bd = bldg_density[r][c]
            cool = water_cool[r][c] * 2.4
            ndvi = round(max(0.08, min(0.65, 0.48 - bd * 0.015 + water_cool[r][c] * 0.1)), 2)
            lst_c = round(base_temp + 1.5 + min(bd * 0.18, 6.2) - cool, 1)
            temps.append(lst_c)
            ndvis.append(ndvi)

            if bd == 0 and water_cool[r][c] == 0:
                continue
            x0, x1 = west + c * d_lon, west + (c + 1) * d_lon
            y0, y1 = south + r * d_lat, south + (r + 1) * d_lat
            features.append(
                {
                    "type": "Feature",
                    "properties": {"lst_c": lst_c, "ndvi": ndvi, "bldg_count": bd},
                    "geometry": {"type": "Polygon", "coordinates": [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]},
                }
            )

    return {
        "city_id": city_id,
        "base_temp_c": round(base_temp, 1),
        "max_lst_c": max(temps) if temps else base_temp,
        "avg_ndvi": round(sum(ndvis) / len(ndvis), 2) if ndvis else 0.35,
        "satellite_scene": satellite_scene,
        "heat_geojson": {"type": "FeatureCollection", "features": features},
    }


def compute_population_layer(city_id: str, lat: float, lon: float, radius_km: float, year: int = 2026) -> dict:
    city_dir = settings.cities_dir / city_id
    south, west, north, east = _bbox(lat, lon, radius_km)
    n = 18
    d_lat = (north - south) / n
    d_lon = (east - west) / n

    growth_factor = (1.024) ** max(0, year - 2026)
    bldg_grid = [[0] * n for _ in range(n)]

    bldg_path = city_dir / "buildings.geojson"
    if bldg_path.exists():
        for feat in json.loads(bldg_path.read_text(encoding="utf-8")).get("features", []):
            ring = (feat.get("geometry") or {}).get("coordinates", [[]])[0]
            if not ring:
                continue
            c = int((ring[0][0] - west) / d_lon)
            r = int((ring[0][1] - south) / d_lat)
            if 0 <= r < n and 0 <= c < n:
                bldg_grid[r][c] += 1

    features = []
    total_pop = 0
    for r in range(n):
        cy = south + (r + 0.5) * d_lat
        for c in range(n):
            cx = west + (c + 0.5) * d_lon
            dist_norm = math.sqrt(((cy - lat) / max((north - south) / 2, 0.001)) ** 2 + ((cx - lon) / max((east - west) / 2, 0.001)) ** 2)
            if dist_norm > 1.0:
                continue
            bd = bldg_grid[r][c]
            base_pop = max(80, bd * 4.5 + max(0, (1.0 - dist_norm) * 420))
            pop = int(base_pop * growth_factor)
            total_pop += pop

            x0, x1 = west + c * d_lon, west + (c + 1) * d_lon
            y0, y1 = south + r * d_lat, south + (r + 1) * d_lat
            features.append(
                {
                    "type": "Feature",
                    "properties": {"population": pop, "height": min(pop * 0.28, 320)},
                    "geometry": {"type": "Polygon", "coordinates": [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]]},
                }
            )

    return {
        "city_id": city_id,
        "year": year,
        "growth_pct": round((growth_factor - 1.0) * 100.0, 1),
        "estimated_total_population": total_pop,
        "population_geojson": {"type": "FeatureCollection", "features": features},
    }