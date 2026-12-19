import asyncio
import json
import math
import httpx

from app.config import settings

OPEN_METEO_ELEVATION_URL = "https://api.open-meteo.com/v1/elevation"
OPEN_METEO_WEATHER_URL = "https://api.open-meteo.com/v1/forecast"


def _bbox(lat: float, lon: float, radius_m: int) -> tuple[float, float, float, float]:
    d_lat = radius_m / 111320.0
    d_lon = radius_m / (111320.0 * max(math.cos(math.radians(lat)), 0.1))
    return (lat - d_lat, lon - d_lon, lat + d_lat, lon + d_lon)


async def get_or_fetch_dem_grid(
    city_id: str, lat: float, lon: float, radius_km: float
) -> dict:
    """Fetch a 25x25 Copernicus GLO-90 elevation grid via Open-Meteo Elevation API and cache it."""
    city_dir = settings.cities_dir / city_id
    dem_path = city_dir / "dem_grid.json"

    if dem_path.exists():
        return json.loads(dem_path.read_text(encoding="utf-8"))

    radius_m = int(radius_km * 1000)
    south, west, north, east = _bbox(lat, lon, radius_m)
    rows, cols = 25, 25

    lats_1d = [south + (north - south) * r / (rows - 1) for r in range(rows)]
    lons_1d = [west + (east - west) * c / (cols - 1) for c in range(cols)]

    coords = []
    for r in range(rows):
        for c in range(cols):
            coords.append((round(lats_1d[r], 5), round(lons_1d[c], 5)))

    chunks = [coords[i : i + 100] for i in range(0, len(coords), 100)]

    async def _fetch_chunk(client: httpx.AsyncClient, chunk: list[tuple[float, float]]) -> list[float]:
        params = {
            "latitude": ",".join(str(p[0]) for p in chunk),
            "longitude": ",".join(str(p[1]) for p in chunk),
        }
        resp = await client.get(OPEN_METEO_ELEVATION_URL, params=params)
        resp.raise_for_status()
        return resp.json().get("elevation", [10.0] * len(chunk))

    elevations_flat: list[float] = []
    source = "Copernicus DEM (via Open-Meteo)"
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            results = await asyncio.gather(*[_fetch_chunk(client, ch) for ch in chunks])
            for res in results:
                elevations_flat.extend(float(v or 0.0) for v in res)
    except Exception:
        source = "Estimated Terrain Fallback"
        elevations_flat = [
            15.0 + 4.0 * math.sin(p[0] * 120.0) + 3.0 * math.cos(p[1] * 120.0)
            for p in coords
        ]

    grid = [elevations_flat[r * cols : (r + 1) * cols] for r in range(rows)]

    dem_data = {
        "south": south,
        "west": west,
        "north": north,
        "east": east,
        "rows": rows,
        "cols": cols,
        "min_elev_m": round(min(elevations_flat), 1),
        "max_elev_m": round(max(elevations_flat), 1),
        "source": source,
        "grid": grid,
    }
    dem_path.write_text(json.dumps(dem_data), encoding="utf-8")
    return dem_data


async def fetch_live_weather(lat: float, lon: float) -> dict:
    """Fetch live weather & rainfall from Open-Meteo (free, no key)."""
    params = {
        "latitude": round(lat, 4),
        "longitude": round(lon, 4),
        "current": "temperature_2m,relative_humidity_2m,precipitation,rain,wind_speed_10m",
        "daily": "precipitation_sum,rain_sum",
        "timezone": "auto",
        "forecast_days": 3,
    }
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.get(OPEN_METEO_WEATHER_URL, params=params)
            resp.raise_for_status()
            data = resp.json()
            cur = data.get("current") or {}
            daily = data.get("daily") or {}
            return {
                "temperature_c": cur.get("temperature_2m"),
                "humidity_pct": cur.get("relative_humidity_2m"),
                "rain_mm_hr": cur.get("rain", 0.0) or 0.0,
                "precipitation_mm": cur.get("precipitation", 0.0) or 0.0,
                "wind_kmh": cur.get("wind_speed_10m"),
                "daily_rain_forecast_mm": daily.get("rain_sum", []),
                "source": "Open-Meteo",
            }
    except Exception:
        return {
            "temperature_c": None,
            "humidity_pct": None,
            "rain_mm_hr": 0.0,
            "precipitation_mm": 0.0,
            "wind_kmh": None,
            "daily_rain_forecast_mm": [],
            "source": "Unavailable",
        }