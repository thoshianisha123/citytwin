import json
import networkx as nx
from app.config import settings


def _parse_edge_uv(edge_id: str) -> tuple[str, str] | None:
    parts = str(edge_id).split("_")
    if len(parts) >= 2:
        return parts[0], parts[1]
    return None


def run_traffic_simulation(
    city_id: str,
    closed_edge_ids: list[str],
    vehicle_multiplier: float = 1.0,
) -> dict:
    city_dir = settings.cities_dir / city_id
    graph_path = city_dir / "road_network.graphml"
    roads_path = city_dir / "roads.geojson"

    if not graph_path.exists() or not roads_path.exists():
        raise FileNotFoundError("Road network data not found for this city.")

    G_base = nx.read_graphml(graph_path)
    roads_fc = json.loads(roads_path.read_text(encoding="utf-8"))

    for _, _, _, data in G_base.edges(keys=True, data=True):
        data["travel_time"] = float(data.get("travel_time", 15.0))
        data["length"] = float(data.get("length", 100.0))

    G_scen = G_base.copy()
    closed_pairs = set()
    for eid in closed_edge_ids:
        uv = _parse_edge_uv(eid)
        if uv:
            closed_pairs.add((uv[0], uv[1]))
            closed_pairs.add((uv[1], uv[0]))

    for u, v in list(closed_pairs):
        if G_scen.has_edge(u, v):
            G_scen.remove_edges_from([(u, v, k) for k in list(G_scen[u][v].keys())])

    nodes_with_pos = [
        (n, float(d.get("x", 0)), float(d.get("y", 0)))
        for n, d in G_base.nodes(data=True)
        if "x" in d and "y" in d
    ]
    if len(nodes_with_pos) < 8:
        raise ValueError("Road graph too small for traffic simulation.")

    nodes_sorted_x = sorted(nodes_with_pos, key=lambda t: t[1])
    nodes_sorted_y = sorted(nodes_with_pos, key=lambda t: t[2])
    step_x = max(1, len(nodes_sorted_x) // 6)
    step_y = max(1, len(nodes_sorted_y) // 6)
    hubs = list({
        nodes_sorted_x[i][0] for i in range(0, len(nodes_sorted_x), step_x)
    } | {
        nodes_sorted_y[i][0] for i in range(0, len(nodes_sorted_y), step_y)
    })[:12]

    def _simulate_assignment(G: nx.MultiDiGraph) -> tuple[float, dict[tuple[str, str], float], int]:
        edge_loads: dict[tuple[str, str], float] = {}
        total_time = 0.0
        completed_trips = 0
        disconnected_trips = 0

        for i, src in enumerate(hubs):
            try:
                lengths, paths = nx.single_source_dijkstra(G, src, weight="travel_time")
            except Exception:
                continue
            for j, dst in enumerate(hubs):
                if i == j:
                    continue
                if dst in lengths:
                    total_time += lengths[dst]
                    completed_trips += 1
                    path = paths[dst]
                    for a, b in zip(path[:-1], path[1:]):
                        pair = (min(str(a), str(b)), max(str(a), str(b)))
                        edge_loads[pair] = edge_loads.get(pair, 0.0) + vehicle_multiplier
                else:
                    disconnected_trips += 1

        avg_min = (total_time / max(completed_trips, 1)) / 60.0
        return avg_min, edge_loads, disconnected_trips

    base_avg_min, base_loads, _ = _simulate_assignment(G_base)
    scen_avg_min, scen_loads, unreachable = _simulate_assignment(G_scen)

    congestion_features = []
    most_affected = []
    bpr_penalty_sum = 0.0
    active_road_count = 0

    closed_set = set(closed_edge_ids)

    for feat in roads_fc.get("features", []):
        props = dict(feat.get("properties") or {})
        eid = str(props.get("edge_id", ""))
        u, v = str(props.get("u", "")), str(props.get("v", ""))
        pair = (min(u, v), max(u, v))
        lanes = max(1, int(props.get("lanes", 1)))
        hw = props.get("highway", "residential")

        capacity = lanes * (4.5 if hw in ("motorway", "trunk", "primary") else 2.8)
        is_closed = eid in closed_set or (u, v) in closed_pairs

        if is_closed:
            vc_ratio = 2.0
            status = "closed"
        else:
            load = scen_loads.get(pair, 0.25 * vehicle_multiplier)
            vc_ratio = round(load / capacity, 2)
            if vc_ratio >= 1.15:
                status = "severe"
            elif vc_ratio >= 0.75:
                status = "moderate"
            else:
                status = "free"

            bpr_factor = 1.0 + 0.15 * (min(vc_ratio, 2.5) ** 4)
            bpr_penalty_sum += bpr_factor
            active_road_count += 1

            base_vc = base_loads.get(pair, 0.25) / capacity
            if vc_ratio > 0.65 and props.get("name"):
                most_affected.append(
                    {
                        "edge_id": eid,
                        "name": props["name"],
                        "highway": hw,
                        "vc_ratio": vc_ratio,
                        "delta_pct": round((vc_ratio - base_vc) * 100.0, 1),
                    }
                )

        props["vc_ratio"] = vc_ratio
        props["traffic_status"] = status
        props["is_closed"] = is_closed
        congestion_features.append(
            {
                "type": "Feature",
                "properties": props,
                "geometry": feat["geometry"],
            }
        )

    avg_bpr = bpr_penalty_sum / max(active_road_count, 1)
    effective_base_min = round(base_avg_min * 1.05, 2)
    effective_after_min = round(scen_avg_min * min(avg_bpr, 2.8), 2)
    delay_pct = round(
        ((effective_after_min - effective_base_min) / max(effective_base_min, 0.1)) * 100.0,
        1,
    )

    most_affected.sort(key=lambda x: x["vc_ratio"], reverse=True)
    seen_names = set()
    top_roads = []
    for item in most_affected:
        if item["name"] not in seen_names:
            seen_names.add(item["name"])
            top_roads.append(item)
        if len(top_roads) >= 6:
            break

    return {
        "city_id": city_id,
        "params": {
            "closed_roads_count": len(closed_edge_ids),
            "vehicle_multiplier": vehicle_multiplier,
        },
        "metrics": {
            "avg_travel_time_before_min": effective_base_min,
            "avg_travel_time_after_min": effective_after_min,
            "delay_pct": delay_pct,
            "unreachable_od_pairs": unreachable,
            "congested_segments": sum(
                1 for f in congestion_features if f["properties"]["traffic_status"] in ("moderate", "severe")
            ),
        },
        "most_affected_roads": top_roads,
        "traffic_geojson": {
            "type": "FeatureCollection",
            "features": congestion_features,
        },
    }