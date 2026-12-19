import json
import math
import numpy as np
from shapely.geometry import Point, shape

from app.config import settings
from app.services.dem_service import get_or_fetch_dem_grid


def _upsample_grid(grid_2d: list[list[float]], target_n: int = 72) -> np.ndarray:
    arr = np.array(grid_2d, dtype=np.float64)
    r_in, c_in = arr.shape
    y_old = np.linspace(0, 1, r_in)
    x_old = np.linspace(0, 1, c_in)
    y_new = np.linspace(0, 1, target_n)
    x_new = np.linspace(0, 1, target_n)

    temp = np.array([np.interp(x_new, x_old, row) for row in arr])
    out = np.array([np.interp(y_new, y_old, temp[:, col]) for col in range(target_n)]).T
    return out


async def run_flood_simulation(
    city_id: str,
    lat: float,
    lon: float,
    radius_km: float,
    rainfall_mm_hr: float,
    duration_hours: float,
    river_rise_m: float = 0.0,
) -> dict:
    city_dir = settings.cities_dir / city_id
    dem = await get_or_fetch_dem_grid(city_id, lat, lon, radius_km)

    n_cells = 72
    elev = _upsample_grid(dem["grid"], target_n=n_cells)
    south, west, north, east = dem["south"], dem["west"], dem["north"], dem["east"]
    d_lat = (north - south) / n_cells
    d_lon = (east - west) / n_cells

    m_per_deg_lat = 111320.0
    m_per_deg_lon = 111320.0 * max(math.cos(math.radians(lat)), 0.1)
    cell_m = round(d_lat * m_per_deg_lat, 1)
    cell_area_km2 = ((d_lat * m_per_deg_lat) * (d_lon * m_per_deg_lon)) / 1_000_000.0

    padded = np.pad(elev, 3, mode="edge")
    local_mean = np.zeros_like(elev)
    for dy in range(7):
        for dx in range(7):
            local_mean += padded[dy : dy + n_cells, dx : dx + n_cells]
    local_mean /= 49.0

    depression = np.maximum(0.0, local_mean - elev)
    p5, p95 = float(np.percentile(elev, 5)), float(np.percentile(elev, 95))
    elev_span = max(p95 - p5, 2.0)
    lowness = np.clip(1.0 - (elev - p5) / elev_span, 0.0, 1.0)

    # Concentrate floodwater strictly in low basins, valleys & river corridors
    vuln = (lowness ** 2.6) * 1.15 + np.clip(depression / 2.8, 0.0, 0.75) * 0.7

    water_mask = np.zeros_like(elev, dtype=np.float64)
    water_path = city_dir / "water.geojson"
    if water_path.exists():
        water_fc = json.loads(water_path.read_text(encoding="utf-8"))
        for feat in water_fc.get("features", []):
            try:
                geom = shape(feat["geometry"])
                minx, miny, maxx, maxy = geom.bounds
                c0 = max(0, int((minx - west) / d_lon) - 1)
                c1 = min(n_cells - 1, int((maxx - west) / d_lon) + 1)
                r0 = max(0, int((miny - south) / d_lat) - 1)
                r1 = min(n_cells - 1, int((maxy - south) / d_lat) + 1)
                for r in range(r0, r1 + 1):
                    for c in range(c0, c1 + 1):
                        pt = Point(west + (c + 0.5) * d_lon, south + (r + 0.5) * d_lat)
                        if geom.distance(pt) < 0.0028:
                            water_mask[r, c] = 1.0
            except Exception:
                continue

    # Account for continuous stormwater drainage over multi-hour storms
    eff_hours = min(duration_hours, 3.0) + 0.32 * max(0.0, duration_hours - 3.0)
    total_rain_m = (rainfall_mm_hr * eff_hours) / 1000.0
    runoff_m = total_rain_m * 0.68

    depth_grid = np.zeros_like(elev)
    if total_rain_m > 0.02 or river_rise_m > 0.0:
        inundation = (
            runoff_m * vuln * 1.45
            + water_mask * (river_rise_m * 0.55 + runoff_m * 0.85) * (0.35 + 0.65 * lowness)
        )
        drain_capacity_m = 0.07 + 0.008 * duration_hours
        depth_grid = np.maximum(0.0, inundation - drain_capacity_m)

    depth_grid = np.clip(depth_grid, 0.0, 2.8)
    radius_deg_lat = (radius_km * 1000.0) / m_per_deg_lat
    radius_deg_lon = (radius_km * 1000.0) / m_per_deg_lon

    flood_features = []
    flooded_cells = 0
    max_depth = 0.0

    for r in range(n_cells):
        cy = south + (r + 0.5) * d_lat
        for c in range(n_cells):
            cx = west + (c + 0.5) * d_lon
            if ((cy - lat) / radius_deg_lat) ** 2 + ((cx - lon) / radius_deg_lon) ** 2 > 1.0:
                continue
            d = float(depth_grid[r, c])
            if d < 0.09:
                continue
            flooded_cells += 1
            if d > max_depth:
                max_depth = d

            severity = "severe" if d >= 0.85 else ("moderate" if d >= 0.35 else "low")
            x0, x1 = west + c * d_lon, west + (c + 1) * d_lon
            y0, y1 = south + r * d_lat, south + (r + 1) * d_lat
            flood_features.append(
                {
                    "type": "Feature",
                    "properties": {
                        "depth_m": round(d, 2),
                        "severity": severity,
                        "elev_m": round(float(elev[r, c]), 1),
                        "lon": round(cx, 6),
                        "lat": round(cy, 6),
                        "cell_m": cell_m,
                    },
                    "geometry": {
                        "type": "Polygon",
                        "coordinates": [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]],
                    },
                }
            )

    def _cell_depth(px: float, py: float) -> float:
        c = int((px - west) / d_lon)
        r = int((py - south) / d_lat)
        if 0 <= r < n_cells and 0 <= c < n_cells:
            return float(depth_grid[r, c])
        return 0.0

    buildings_affected = 0
    flooded_building_ids = []
    bldg_path = city_dir / "buildings.geojson"
    if bldg_path.exists():
        bldg_fc = json.loads(bldg_path.read_text(encoding="utf-8"))
        for feat in bldg_fc.get("features", []):
            ring = (feat.get("geometry") or {}).get("coordinates", [[]])[0]
            if not ring:
                continue
            if _cell_depth(ring[0][0], ring[0][1]) >= 0.12:
                buildings_affected += 1
                bid = (feat.get("properties") or {}).get("id")
                if bid:
                    flooded_building_ids.append(str(bid))

    flooded_edge_ids = []
    flooded_named_roads = []
    roads_affected_km = 0.0
    roads_path = city_dir / "roads.geojson"
    if roads_path.exists():
        roads_fc = json.loads(roads_path.read_text(encoding="utf-8"))
        for feat in roads_fc.get("features", []):
            coords = (feat.get("geometry") or {}).get("coordinates", [])
            if not coords:
                continue
            mid = coords[len(coords) // 2]
            d = _cell_depth(mid[0], mid[1])
            if d >= 0.14:
                props = feat.get("properties") or {}
                flooded_edge_ids.append(props.get("edge_id"))
                roads_affected_km += float(props.get("length_m", 0.0)) / 1000.0
                rname = props.get("name", "")
                if rname and not rname.endswith("Road"):
                    flooded_named_roads.append(
                        {"label": f"{rname} ({round(d, 1)}m)", "lon": mid[0], "lat": mid[1], "depth": d}
                    )

    facilities_at_risk = []
    fac_path = city_dir / "facilities.geojson"
    if fac_path.exists():
        fac_fc = json.loads(fac_path.read_text(encoding="utf-8"))
        for feat in fac_fc.get("features", []):
            coords = (feat.get("geometry") or {}).get("coordinates", [])
            if len(coords) < 2:
                continue
            d = _cell_depth(coords[0], coords[1])
            if d >= 0.12:
                props = feat.get("properties") or {}
                facilities_at_risk.append(
                    {
                        "name": props.get("name", "Facility"),
                        "amenity": props.get("amenity", "facility"),
                        "depth_m": round(d, 2),
                        "lon": round(coords[0], 6),
                        "lat": round(coords[1], 6),
                    }
                )

    facilities_at_risk.sort(key=lambda x: x["depth_m"], reverse=True)
    flooded_named_roads.sort(key=lambda x: x["depth"], reverse=True)

    # Max 3 far-apart hotspots so labels stay ultra-clean
    flood_hotspots = []
    def _far_enough(lon_p: float, lat_p: float) -> bool:
        for h in flood_hotspots:
            if ((h["lon"] - lon_p) ** 2 + (h["lat"] - lat_p) ** 2) < (0.018 ** 2):
                return False
        return True

    for fac in facilities_at_risk:
        if len(flood_hotspots) >= 2:
            break
        if _far_enough(fac["lon"], fac["lat"]):
            flood_hotspots.append({
                "label": f"{fac['name'][:20]} ({fac['depth_m']}m)",
                "lon": fac["lon"],
                "lat": fac["lat"],
                "kind": "facility",
            })

    for rd in flooded_named_roads:
        if len(flood_hotspots) >= 3:
            break
        if _far_enough(rd["lon"], rd["lat"]):
            flood_hotspots.append({
                "label": rd["label"][:24],
                "lon": rd["lon"],
                "lat": rd["lat"],
                "kind": "road",
            })

    flooded_area_km2 = round(flooded_cells * cell_area_km2, 2)
    est_pop_at_risk = int(buildings_affected * 4.2)

    return {
        "city_id": city_id,
        "params": {
            "rainfall_mm_hr": rainfall_mm_hr,
            "duration_hours": duration_hours,
            "river_rise_m": river_rise_m,
            "total_rainfall_mm": round(rainfall_mm_hr * duration_hours, 1),
        },
        "dem_source": dem["source"],
        "elevation_range_m": [dem["min_elev_m"], dem["max_elev_m"]],
        "metrics": {
            "flooded_area_km2": flooded_area_km2,
            "max_depth_m": round(max_depth, 2),
            "buildings_affected": buildings_affected,
            "roads_affected_km": round(roads_affected_km, 2),
            "flooded_roads_count": len(flooded_edge_ids),
            "facilities_at_risk_count": len(facilities_at_risk),
            "estimated_population_at_risk": est_pop_at_risk,
        },
        "facilities_at_risk": facilities_at_risk[:25],
        "flooded_edge_ids": flooded_edge_ids,
        "flooded_building_ids": flooded_building_ids,
        "flood_hotspots": flood_hotspots,
        "flood_geojson": {
            "type": "FeatureCollection",
            "features": flood_features,
        },
    }