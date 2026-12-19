import json
import networkx as nx
from app.config import settings


def _dist_sq(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    return (lon1 - lon2) ** 2 + (lat1 - lat2) ** 2


def _nearest_node(G: nx.MultiDiGraph, lon: float, lat: float) -> str | None:
    best_n = None
    best_d = float("inf")
    for n, data in G.nodes(data=True):
        if "x" not in data or "y" not in data:
            continue
        d = _dist_sq(float(data["x"]), float(data["y"]), lon, lat)
        if d < best_d:
            best_d = d
            best_n = n
    return best_n


def find_emergency_route(
    city_id: str,
    from_lat: float,
    from_lon: float,
    to_type: str = "hospital",
    avoid_edge_ids: list[str] | None = None,
) -> dict:
    city_dir = settings.cities_dir / city_id
    graph_path = city_dir / "road_network.graphml"
    fac_path = city_dir / "facilities.geojson"

    if not graph_path.exists() or not fac_path.exists():
        raise FileNotFoundError("Road network or facilities missing for this city.")

    G_base = nx.read_graphml(graph_path)
    for _, _, _, data in G_base.edges(keys=True, data=True):
        data["travel_time"] = float(data.get("travel_time", 15.0))
        data["length"] = float(data.get("length", 100.0))

    fac_fc = json.loads(fac_path.read_text(encoding="utf-8"))
    target_amenities = {"hospital", "clinic"} if to_type == "hospital" else {to_type}
    candidates = [
        f for f in fac_fc.get("features", [])
        if (f.get("properties") or {}).get("amenity") in target_amenities
    ]
    if not candidates:
        raise ValueError(f"No {to_type.replace('_', ' ')} facilities found in OpenStreetMap for this city.")

    candidates.sort(
        key=lambda f: _dist_sq(
            f["geometry"]["coordinates"][0],
            f["geometry"]["coordinates"][1],
            from_lon,
            from_lat,
        )
    )
    top_candidates = candidates[:6]

    src_node = _nearest_node(G_base, from_lon, from_lat)
    if not src_node:
        raise ValueError("Could not snap starting point to road network.")

    G_safe = G_base.copy()
    avoid_set = set(avoid_edge_ids or [])
    for eid in avoid_set:
        parts = str(eid).split("_")
        if len(parts) >= 2:
            u, v = parts[0], parts[1]
            for a, b in ((u, v), (v, u)):
                if G_safe.has_edge(a, b):
                    G_safe.remove_edges_from([(a, b, k) for k in list(G_safe[a][b].keys())])

    def _best_path(G: nx.MultiDiGraph):
        best = None
        for fac in top_candidates:
            fx, fy = fac["geometry"]["coordinates"][:2]
            dst_node = _nearest_node(G, fx, fy)
            if not dst_node:
                continue
            try:
                t_sec = nx.shortest_path_length(G, src_node, dst_node, weight="travel_time")
                path = nx.shortest_path(G, src_node, dst_node, weight="travel_time")
                if best is None or t_sec < best["time_s"]:
                    best = {"fac": fac, "time_s": t_sec, "path": path}
            except nx.NetworkXNoPath:
                continue
        return best

    safe_res = _best_path(G_safe)
    base_res = _best_path(G_base)

    rerouted_fallback = False
    if not safe_res:
        if not base_res:
            raise ValueError("No connected road path found from this point to any nearby facility.")
        safe_res = base_res
        rerouted_fallback = True

    path_nodes = safe_res["path"]
    coords = [
        [float(G_base.nodes[n]["x"]), float(G_base.nodes[n]["y"])]
        for n in path_nodes
        if "x" in G_base.nodes[n] and "y" in G_base.nodes[n]
    ]

    total_len_m = 0.0
    for a, b in zip(path_nodes[:-1], path_nodes[1:]):
        edge_dict = G_base.get_edge_data(a, b) or {}
        first_edge = next(iter(edge_dict.values()), {})
        total_len_m += float(first_edge.get("length", 50.0))

    fac_props = safe_res["fac"].get("properties") or {}
    fac_coords = safe_res["fac"]["geometry"]["coordinates"]

    return {
        "city_id": city_id,
        "target_facility": {
            "name": fac_props.get("name", to_type.title()),
            "amenity": fac_props.get("amenity", to_type),
            "coordinates": fac_coords,
        },
        "origin": [from_lon, from_lat],
        "distance_km": round(total_len_m / 1000.0, 2),
        "eta_min": round(safe_res["time_s"] / 60.0, 1),
        "baseline_eta_min": round(base_res["time_s"] / 60.0, 1) if base_res else None,
        "avoided_hazards_count": len(avoid_set),
        "all_paths_blocked_warning": rerouted_fallback,
        "route_geojson": {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "properties": {"type": "emergency_route", "to_type": to_type},
                    "geometry": {"type": "LineString", "coordinates": coords},
                }
            ],
        },
    }