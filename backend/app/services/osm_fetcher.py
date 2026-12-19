import asyncio
import json
import math
import re
from pathlib import Path
from typing import Any

import httpx
import networkx as nx

from app.config import settings

SPEED_BY_HIGHWAY = {
    "motorway": 80.0,
    "motorway_link": 50.0,
    "trunk": 65.0,
    "trunk_link": 45.0,
    "primary": 50.0,
    "primary_link": 35.0,
    "secondary": 40.0,
    "secondary_link": 30.0,
    "tertiary": 35.0,
    "tertiary_link": 25.0,
    "unclassified": 30.0,
    "residential": 25.0,
    "living_street": 15.0,
}

FACILITY_AMENITIES = {"hospital", "clinic", "school", "fire_station", "police"}


def _bbox(lat: float, lon: float, radius_m: int) -> tuple[float, float, float, float]:
    """Fast rectangular bounding box (south, west, north, east) for Overpass B-tree lookup."""
    d_lat = radius_m / 111320.0
    d_lon = radius_m / (111320.0 * max(math.cos(math.radians(lat)), 0.1))
    return (
        round(lat - d_lat, 6),
        round(lon - d_lon, 6),
        round(lat + d_lat, 6),
        round(lon + d_lon, 6),
    )


def _haversine_m(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def _polyline_length_m(coords: list[list[float]]) -> float:
    total = 0.0
    for i in range(len(coords) - 1):
        total += _haversine_m(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1])
    return total


def _parse_height(tags: dict[str, Any]) -> float:
    raw_h = tags.get("height")
    if isinstance(raw_h, str):
        m = re.search(r"(\d+(?:\.\d+)?)", raw_h)
        if m:
            val = float(m.group(1))
            if 2.0 <= val <= 500.0:
                return round(val, 1)
    elif isinstance(raw_h, (int, float)) and 2.0 <= float(raw_h) <= 500.0:
        return round(float(raw_h), 1)

    raw_lvl = tags.get("building:levels")
    if raw_lvl is not None:
        m = re.search(r"(\d+(?:\.\d+)?)", str(raw_lvl))
        if m:
            lvls = float(m.group(1))
            if 1.0 <= lvls <= 150.0:
                return round(lvls * 3.0, 1)

    return 9.0


def _building_category(b_type: Any) -> str:
    val = str(b_type or "yes").lower()
    if val in ("apartments", "residential", "house", "detached", "terrace", "dormitory"):
        return "residential"
    if val in ("commercial", "retail", "office", "hotel", "supermarket"):
        return "commercial"
    if val in ("industrial", "warehouse", "factory"):
        return "industrial"
    if val in ("hospital", "school", "university", "college", "public", "civic", "fire_station"):
        return "civic"
    return "general"


async def _query_overpass_fast(ql: str, label: str = "query") -> dict:
    headers = {"User-Agent": settings.nominatim_user_agent}
    last_exc = None

    async with httpx.AsyncClient(timeout=35.0, follow_redirects=True) as client:
        for base_url in settings.overpass_urls:
            endpoint = f"{base_url.rstrip('/')}/interpreter"
            try:
                print(f"[Overpass:{label}] Trying {endpoint} ...")
                resp = await client.post(endpoint, data={"data": ql}, headers=headers)
                resp.raise_for_status()
                data = resp.json()
                if "elements" in data:
                    print(f"[Overpass:{label}] Success ({len(data['elements'])} items) from {base_url}")
                    return data
            except Exception as exc:
                print(f"[Overpass:{label}] Failed on {base_url}: {exc}")
                last_exc = exc
                await asyncio.sleep(0.5)
    raise RuntimeError(f"Overpass {label} failed: {last_exc}")


async def fetch_core_osm_async(
    lat: float, lon: float, radius_m: int, city_dir: Path
) -> dict:
    """Fetch roads, critical facilities, and water bodies in ONE fast bounding-box Overpass call."""
    s, w, n, e = _bbox(lat, lon, radius_m)

    ql = f"""
    [out:json][timeout:30];
    (
      way["highway"]({s},{w},{n},{e});
      node["amenity"="hospital"]({s},{w},{n},{e});
      way["amenity"="hospital"]({s},{w},{n},{e});
      node["healthcare"="hospital"]({s},{w},{n},{e});
      way["healthcare"="hospital"]({s},{w},{n},{e});
      node["amenity"="clinic"]({s},{w},{n},{e});
      way["amenity"="clinic"]({s},{w},{n},{e});
      node["amenity"="school"]({s},{w},{n},{e});
      way["amenity"="school"]({s},{w},{n},{e});
      node["amenity"="fire_station"]({s},{w},{n},{e});
      way["amenity"="fire_station"]({s},{w},{n},{e});
      node["amenity"="police"]({s},{w},{n},{e});
      way["amenity"="police"]({s},{w},{n},{e});
      way["natural"="water"]({s},{w},{n},{e});
      way["waterway"]({s},{w},{n},{e});
    );
    out geom;
    """

    try:
        data = await _query_overpass_fast(ql, label="core")
    except Exception:
        # Automatic smaller-radius fallback if public Overpass is overloaded on full 5km bbox
        if radius_m > 2500:
            s2, w2, n2, e2 = _bbox(lat, lon, 2500)
            ql = ql.replace(f"({s},{w},{n},{e})", f"({s2},{w2},{n2},{e2})")
            data = await _query_overpass_fast(ql, label="core-2.5km")
        else:
            raise

    elements = data.get("elements", [])

    road_ways = []
    fac_elements = []
    water_ways = []

    for el in elements:
        tags = el.get("tags") or {}
        el_type = el.get("type")

        if el_type == "way" and tags.get("highway") in SPEED_BY_HIGHWAY:
            road_ways.append(el)

        amenity_val = str(tags.get("amenity") or "").lower()
        health_val = str(tags.get("healthcare") or "").lower()
        if amenity_val in FACILITY_AMENITIES or health_val in ("hospital", "clinic"):
            fac_elements.append(el)

        if el_type == "way" and (
            tags.get("natural") == "water"
            or tags.get("waterway") in ("river", "riverbank", "canal", "stream")
        ):
            water_ways.append(el)

    # 1. Build Road Graph & GeoJSON
    node_counts: dict[int, int] = {}
    for el in road_ways:
        for nid in el.get("nodes", []):
            node_counts[nid] = node_counts.get(nid, 0) + 1

    G = nx.MultiDiGraph()
    road_features = []
    bridge_count = 0
    total_road_km = 0.0

    for el in road_ways:
        nids = el.get("nodes") or []
        pts = el.get("geometry") or []
        if len(nids) < 2 or len(nids) != len(pts):
            continue

        tags = el.get("tags") or {}
        hw = str(tags.get("highway", "unclassified"))
        name = str(tags.get("name", ""))
        bridge = str(tags.get("bridge", "")).lower() in ("yes", "true", "viaduct")
        oneway = str(tags.get("oneway", "")).lower() in ("yes", "true", "1") or hw == "motorway"
        speed_kph = SPEED_BY_HIGHWAY.get(hw, 30.0)

        try:
            lanes = max(1, int(re.search(r"\d+", str(tags.get("lanes", ""))).group()))
        except Exception:
            lanes = 2 if hw in ("motorway", "trunk", "primary", "secondary") else 1

        split_idxs = [0]
        for i in range(1, len(nids) - 1):
            if node_counts.get(nids[i], 0) > 1:
                split_idxs.append(i)
        split_idxs.append(len(nids) - 1)

        for a, b in zip(split_idxs[:-1], split_idxs[1:]):
            u, v = int(nids[a]), int(nids[b])
            if u == v:
                continue
            seg_coords = [[pts[k]["lon"], pts[k]["lat"]] for k in range(a, b + 1)]
            length_m = _polyline_length_m(seg_coords)
            if length_m < 1.0:
                continue

            travel_time_s = length_m / max(speed_kph / 3.6, 1.0)
            total_road_km += length_m / 1000.0
            if bridge:
                bridge_count += 1

            G.add_node(u, x=pts[a]["lon"], y=pts[a]["lat"])
            G.add_node(v, x=pts[b]["lon"], y=pts[b]["lat"])
            key = G.add_edge(
                u,
                v,
                length=round(length_m, 1),
                speed_kph=speed_kph,
                travel_time=round(travel_time_s, 1),
                highway=hw,
                name=name,
                bridge=bridge,
                lanes=lanes,
            )
            if not oneway:
                G.add_edge(
                    v,
                    u,
                    length=round(length_m, 1),
                    speed_kph=speed_kph,
                    travel_time=round(travel_time_s, 1),
                    highway=hw,
                    name=name,
                    bridge=bridge,
                    lanes=lanes,
                )

            road_features.append(
                {
                    "type": "Feature",
                    "properties": {
                        "edge_id": f"{u}_{v}_{key}",
                        "u": u,
                        "v": v,
                        "key": key,
                        "name": name or f"{hw.replace('_', ' ').title()} Road",
                        "highway": hw,
                        "bridge": bridge,
                        "lanes": lanes,
                        "length_m": round(length_m, 1),
                        "speed_kph": speed_kph,
                        "travel_time_s": round(travel_time_s, 1),
                    },
                    "geometry": {"type": "LineString", "coordinates": seg_coords},
                }
            )

    nx.write_graphml(G, city_dir / "road_network.graphml")
    (city_dir / "roads.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": road_features}),
        encoding="utf-8",
    )

    # 2. Build Facilities GeoJSON
    fac_features = []
    seen_fac = set()
    fac_counts = {"hospital": 0, "school": 0, "fire_station": 0, "police": 0, "clinic": 0}

    for el in fac_elements:
        eid = f"{el.get('type')}_{el.get('id')}"
        if eid in seen_fac:
            continue
        seen_fac.add(eid)

        if "lat" in el and "lon" in el:
            pt = [el["lon"], el["lat"]]
        elif el.get("geometry"):
            pts = el["geometry"]
            pt = [
                round(sum(p["lon"] for p in pts) / len(pts), 6),
                round(sum(p["lat"] for p in pts) / len(pts), 6),
            ]
        else:
            continue

        tags = el.get("tags") or {}
        amenity = str(tags.get("amenity") or tags.get("healthcare") or "hospital").lower()
        if amenity not in fac_counts:
            amenity = "hospital"
        fac_counts[amenity] += 1
        name = tags.get("name") or amenity.replace("_", " ").title()

        fac_features.append(
            {
                "type": "Feature",
                "properties": {"id": eid, "name": str(name), "amenity": amenity},
                "geometry": {"type": "Point", "coordinates": pt},
            }
        )

    (city_dir / "facilities.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": fac_features}),
        encoding="utf-8",
    )

    # 3. Build Water GeoJSON
    water_features = []
    for el in water_ways:
        pts = el.get("geometry")
        if not pts or len(pts) < 2:
            continue
        coords = [[p["lon"], p["lat"]] for p in pts]
        tags = el.get("tags") or {}
        is_poly = (
            tags.get("natural") == "water"
            or tags.get("waterway") == "riverbank"
            or (len(coords) >= 4 and coords[0] == coords[-1])
        )
        if is_poly:
            if coords[0] != coords[-1]:
                coords.append(coords[0])
            if len(coords) < 4:
                continue
            geom = {"type": "Polygon", "coordinates": [coords]}
        else:
            geom = {"type": "LineString", "coordinates": coords}

        water_features.append(
            {
                "type": "Feature",
                "properties": {
                    "id": str(el.get("id", "")),
                    "name": str(tags.get("name", "")),
                    "water_type": str(tags.get("waterway") or tags.get("natural") or "water"),
                    "is_polygon": is_poly,
                },
                "geometry": geom,
            }
        )

    (city_dir / "water.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": water_features}),
        encoding="utf-8",
    )

    return {
        "road_segments": len(road_features),
        "road_nodes": G.number_of_nodes(),
        "total_road_km": round(total_road_km, 2),
        "bridges_count": bridge_count,
        "facilities_count": len(fac_features),
        "hospitals_count": fac_counts["hospital"] + fac_counts["clinic"],
        "schools_count": fac_counts["school"],
        "fire_stations_count": fac_counts["fire_station"],
        "police_count": fac_counts["police"],
        "water_features_count": len(water_features),
    }


async def fetch_buildings_async(lat: float, lon: float, radius_m: int, city_dir: Path) -> dict:
    out_path = city_dir / "buildings.geojson"
    bldg_radius = min(radius_m, 2500)
    s, w, n, e = _bbox(lat, lon, bldg_radius)
    ql = f"""
    [out:json][timeout:25];
    way["building"]({s},{w},{n},{e});
    out geom 5000;
    """

    features = []
    heights = []
    try:
        data = await _query_overpass_fast(ql, label="buildings")
        for el in data.get("elements", []):
            pts = el.get("geometry")
            if not pts or len(pts) < 3:
                continue
            ring = [[p["lon"], p["lat"]] for p in pts]
            if ring[0] != ring[-1]:
                ring.append(ring[0])
            if len(ring) < 4:
                continue

            tags = el.get("tags") or {}
            h = _parse_height(tags)
            heights.append(h)
            b_type = tags.get("building", "yes")
            cat = _building_category(b_type)

            features.append(
                {
                    "type": "Feature",
                    "properties": {
                        "id": str(el.get("id", "")),
                        "name": str(tags.get("name", "")),
                        "building_type": str(b_type),
                        "category": cat,
                        "height": h,
                    },
                    "geometry": {"type": "Polygon", "coordinates": [ring]},
                }
            )
    except Exception as exc:
        print(f"[Buildings] Warning: {exc}")

    out_path.write_text(
        json.dumps({"type": "FeatureCollection", "features": features}),
        encoding="utf-8",
    )
    avg_h = round(sum(heights) / len(heights), 1) if heights else 0.0
    return {"buildings_count": len(features), "avg_height_m": avg_h}