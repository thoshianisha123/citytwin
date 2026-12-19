import json
import re
import httpx

from app.config import settings
from app.services.env_layers import fetch_air_quality_layer
from app.services.emergency_router import find_emergency_route
from app.services.flood_sim import run_flood_simulation
from app.services.traffic_sim import run_traffic_simulation

ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages"

TOOLS = [
    {
        "name": "geocode_place",
        "description": "Find coordinates of a landmark, bridge, or area inside the active city.",
        "input_schema": {
            "type": "object",
            "properties": {"place_name": {"type": "string"}},
            "required": ["place_name"],
        },
    },
    {
        "name": "close_road",
        "description": "Find road or bridge edge IDs matching a road name or 'bridge'.",
        "input_schema": {
            "type": "object",
            "properties": {"road_query": {"type": "string"}},
            "required": ["road_query"],
        },
    },
    {
        "name": "run_flood_sim",
        "description": "Run a DEM-based flood simulation for given rainfall (mm/hr), duration (hours), and river rise (m).",
        "input_schema": {
            "type": "object",
            "properties": {
                "rainfall_mm_hr": {"type": "number"},
                "duration_hours": {"type": "number"},
                "river_rise_m": {"type": "number"},
            },
            "required": ["rainfall_mm_hr", "duration_hours"],
        },
    },
    {
        "name": "run_traffic_sim",
        "description": "Run a traffic what-if simulation closing specified road edge_ids or scaling traffic volume.",
        "input_schema": {
            "type": "object",
            "properties": {
                "closed_edge_ids": {"type": "array", "items": {"type": "string"}},
                "vehicle_multiplier": {"type": "number"},
            },
        },
    },
    {
        "name": "find_route",
        "description": "Find fastest emergency ambulance or fire route from a lat/lon point to nearest hospital or fire_station avoiding blocked roads.",
        "input_schema": {
            "type": "object",
            "properties": {
                "from_lat": {"type": "number"},
                "from_lon": {"type": "number"},
                "to_type": {"type": "string", "enum": ["hospital", "fire_station", "police"]},
                "avoid_edge_ids": {"type": "array", "items": {"type": "string"}},
            },
        },
    },
    {
        "name": "get_air_quality",
        "description": "Fetch live air quality (PM2.5, PM10, AQI) for the city.",
        "input_schema": {"type": "object", "properties": {}},
    },
]


def _find_matching_edges(city_id: str, query: str) -> list[str]:
    roads_path = settings.cities_dir / city_id / "roads.geojson"
    if not roads_path.exists():
        return []
    fc = json.loads(roads_path.read_text(encoding="utf-8"))
    q = query.lower()
    is_bridge = "bridge" in q or "flyover" in q
    matched = []
    for feat in fc.get("features", []):
        props = feat.get("properties") or {}
        name = str(props.get("name", "")).lower()
        if is_bridge and props.get("bridge"):
            matched.append(props["edge_id"])
        elif q in name and len(q) > 2:
            matched.append(props["edge_id"])
    return matched[:12]


async def _execute_tool(name: str, args: dict, city: dict, state: dict) -> dict:
    city_id = city["city_id"]
    if name == "geocode_place":
        q = f"{args.get('place_name', '')}, {city['name']}"
        async with httpx.AsyncClient(timeout=10.0) as client:
            r = await client.get(
                settings.nominatim_url,
                params={"q": q, "format": "jsonv2", "limit": 1},
                headers={"User-Agent": settings.nominatim_user_agent},
            )
            items = r.json() if r.status_code == 200 else []
            if items:
                return {"lat": float(items[0]["lat"]), "lon": float(items[0]["lon"]), "display_name": items[0].get("display_name")}
            return {"lat": city["lat"], "lon": city["lon"], "note": "Used city center"}

    if name == "close_road":
        edges = _find_matching_edges(city_id, args.get("road_query", "bridge"))
        state["closed_edges"] = list(set(state.get("closed_edges", []) + edges))
        return {"closed_edge_ids": edges, "count": len(edges)}

    if name == "run_flood_sim":
        res = await run_flood_simulation(
            city_id=city_id,
            lat=city["lat"],
            lon=city["lon"],
            radius_km=city["radius_km"],
            rainfall_mm_hr=float(args.get("rainfall_mm_hr", 80.0)),
            duration_hours=float(args.get("duration_hours", 4.0)),
            river_rise_m=float(args.get("river_rise_m", 0.5)),
        )
        state["flood_result"] = res
        return {"metrics": res["metrics"], "facilities_at_risk_sample": res["facilities_at_risk"][:5], "flooded_edges_count": len(res["flooded_edge_ids"])}

    if name == "run_traffic_sim":
        closed = args.get("closed_edge_ids") or state.get("closed_edges", [])
        if state.get("flood_result"):
            closed = list(set(closed + state["flood_result"].get("flooded_edge_ids", [])[:40]))
        res = run_traffic_simulation(
            city_id=city_id,
            closed_edge_ids=closed,
            vehicle_multiplier=float(args.get("vehicle_multiplier", 1.25)),
        )
        state["traffic_result"] = res
        return {"metrics": res["metrics"], "most_affected_roads": res["most_affected_roads"][:4]}

    if name == "find_route":
        avoid = args.get("avoid_edge_ids") or state.get("closed_edges", [])
        if state.get("flood_result"):
            avoid = list(set(avoid + state["flood_result"].get("flooded_edge_ids", [])))
        res = find_emergency_route(
            city_id=city_id,
            from_lat=float(args.get("from_lat", city["lat"] + 0.015)),
            from_lon=float(args.get("from_lon", city["lon"] - 0.015)),
            to_type=args.get("to_type", "hospital"),
            avoid_edge_ids=avoid,
        )
        state["route_result"] = res
        return {
            "target_facility": res["target_facility"]["name"],
            "distance_km": res["distance_km"],
            "eta_min": res["eta_min"],
            "avoided_hazards_count": res["avoided_hazards_count"],
        }

    if name == "get_air_quality":
        res = await fetch_air_quality_layer(city_id, city["lat"], city["lon"], city["radius_km"])
        state["aq_result"] = res
        return {"current": res["current"], "source": res["source"]}

    return {"error": f"Unknown tool {name}"}


async def ask_city_assistant(city: dict, message: str, language: str = "en") -> dict:
    lang_map = {"en": "English", "te": "Telugu", "hi": "Hindi"}
    lang_name = lang_map.get(language, "English")
    state: dict = {"closed_edges": []}
    tools_used: list[str] = []

    has_claude_key = bool(
        settings.anthropic_api_key
        and "your_anthropic_api_key" not in settings.anthropic_api_key
    )

    if has_claude_key:
        system_prompt = (
            f"You are CityTwin AI, an urban simulation assistant for {city['name']} ({city['display_name']}). "
            f"Always use the simulation tools to answer 'what-if' questions with real numbers. "
            f"Reply clearly and concisely in {lang_name}."
        )
        messages = [{"role": "user", "content": message}]
        headers = {
            "x-api-key": settings.anthropic_api_key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        }

        async with httpx.AsyncClient(timeout=45.0) as client:
            for _ in range(5):
                resp = await client.post(
                    ANTHROPIC_API_URL,
                    headers=headers,
                    json={
                        "model": settings.anthropic_model,
                        "max_tokens": 900,
                        "system": system_prompt,
                        "tools": TOOLS,
                        "messages": messages,
                    },
                )
                resp.raise_for_status()
                data = resp.json()
                stop_reason = data.get("stop_reason")
                content = data.get("content", [])
                messages.append({"role": "assistant", "content": content})

                if stop_reason != "tool_use":
                    text_blocks = [b["text"] for b in content if b.get("type") == "text"]
                    return {
                        "reply": "\n".join(text_blocks),
                        "language": language,
                        "tools_used": tools_used,
                        "used_claude": True,
                        "results": {
                            "flood": state.get("flood_result"),
                            "traffic": state.get("traffic_result"),
                            "route": state.get("route_result"),
                            "aq": state.get("aq_result"),
                        },
                    }

                tool_results = []
                for block in content:
                    if block.get("type") == "tool_use":
                        tname = block["name"]
                        tools_used.append(tname)
                        try:
                            out = await _execute_tool(tname, block.get("input") or {}, city, state)
                        except Exception as exc:
                            out = {"error": str(exc)}
                        tool_results.append(
                            {
                                "type": "tool_result",
                                "tool_use_id": block["id"],
                                "content": json.dumps(out),
                            }
                        )
                messages.append({"role": "user", "content": tool_results})

    msg_l = message.lower()
    summary_parts = []

    if any(w in msg_l for w in ("rain", "flood", "water", "storm", "varsham", "barish")):
        nums = re.findall(r"\d+(?:\.\d+)?", msg_l)
        rain = float(nums[0]) if nums else 85.0
        rain = min(max(rain, 20.0), 250.0)
        tools_used.append("run_flood_sim")
        f_out = await _execute_tool("run_flood_sim", {"rainfall_mm_hr": rain, "duration_hours": 4.0, "river_rise_m": 0.8}, city, state)
        m = f_out["metrics"]
        summary_parts.append(
            f"Flood Simulation ({rain} mm/hr, 4 hrs): {m['flooded_area_km2']} km2 flooded, "
            f"{m['buildings_affected']} buildings & {m['roads_affected_km']} km roads affected, "
            f"~{m['estimated_population_at_risk']} people at risk, {m['facilities_at_risk_count']} critical facilities impacted."
        )

    if any(w in msg_l for w in ("bridge", "close", "traffic", "road", "jam", "block")):
        tools_used.append("close_road")
        await _execute_tool("close_road", {"road_query": "bridge" if "bridge" in msg_l else "main"}, city, state)
        tools_used.append("run_traffic_sim")
        t_out = await _execute_tool("run_traffic_sim", {"vehicle_multiplier": 1.3}, city, state)
        tm = t_out["metrics"]
        summary_parts.append(
            f"Traffic Simulation: Travel time rises from {tm['avg_travel_time_before_min']} min to "
            f"{tm['avg_travel_time_after_min']} min (+{tm['delay_pct']}% delay), {tm['congested_segments']} road segments congested."
        )

    if any(w in msg_l for w in ("route", "ambulance", "hospital", "fire", "emergency")):
        tools_used.append("find_route")
        r_out = await _execute_tool("find_route", {"to_type": "fire_station" if "fire" in msg_l else "hospital"}, city, state)
        summary_parts.append(
            f"Emergency Route: Nearest {r_out['target_facility']} is {r_out['distance_km']} km away "
            f"(ETA: {r_out['eta_min']} min, avoiding {r_out['avoided_hazards_count']} hazard segments)."
        )

    if any(w in msg_l for w in ("air", "aqi", "pollution", "pm2.5")):
        tools_used.append("get_air_quality")
        aq_out = await _execute_tool("get_air_quality", {}, city, state)
        c = aq_out["current"]
        summary_parts.append(f"Live Air Quality: US AQI {c['us_aqi']}, PM2.5 {c['pm2_5']} ug/m3, PM10 {c['pm10']} ug/m3.")

    if not summary_parts:
        tools_used.append("run_flood_sim")
        f_out = await _execute_tool("run_flood_sim", {"rainfall_mm_hr": 70.0, "duration_hours": 3.0, "river_rise_m": 0.5}, city, state)
        m = f_out["metrics"]
        summary_parts.append(
            f"Baseline Risk Check for {city['name']}: At 70 mm/hr rain, {m['flooded_area_km2']} km2 may flood "
            f"affecting {m['buildings_affected']} buildings."
        )

    reply_text = " ".join(summary_parts)
    if language == "te":
        reply_text = f"[{city['name']} విశ్లేషణ] " + reply_text + " (పూర్తి తెలుగు AI సంభాషణ కోసం .env లో ANTHROPIC_API_KEY జత చేయండి.)"
    elif language == "hi":
        reply_text = f"[{city['name']} विश्लेषण] " + reply_text + " (पूर्ण हिंदी AI उत्तर के लिए .env में ANTHROPIC_API_KEY जोड़ें।)"

    return {
        "reply": reply_text,
        "language": language,
        "tools_used": tools_used,
        "used_claude": False,
        "results": {
            "flood": state.get("flood_result"),
            "traffic": state.get("traffic_result"),
            "route": state.get("route_result"),
            "aq": state.get("aq_result"),
        },
    }