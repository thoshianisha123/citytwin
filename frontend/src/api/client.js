
const API_BASE = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:8000"
).replace(/\/$/, "");

async function postJson(path, body) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Request failed (${res.status})`);
  }

  return res.json();
}

async function getJson(path) {
  const res = await fetch(`${API_BASE}${path}`);

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Request failed (${res.status})`);
  }

  return res.json();
}

export { API_BASE };

export const createCityTwin = (name, radiusKm = 5.0) =>
  postJson("/api/city", { name, radius_km: radiusKm });

export async function fetchCachedCities() {
  const res = await fetch(`${API_BASE}/api/cities`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.cities || [];
}

export const fetchCityData = (cityId) =>
  getJson(`/api/city/${encodeURIComponent(cityId)}/data`);

export const fetchCityWeather = (cityId) =>
  getJson(`/api/city/${encodeURIComponent(cityId)}/weather`);

export const runFloodSim = (cityId, rainfallMmHr, durationHours, riverRiseM) =>
  postJson("/api/simulate/flood", {
    city_id: cityId,
    rainfall_mm_hr: rainfallMmHr,
    duration_hours: durationHours,
    river_rise_m: riverRiseM,
  });

export const runTrafficSim = (
  cityId,
  closedRoads,
  vehicleMultiplier,
  proposedRoads = []
) =>
  postJson("/api/simulate/traffic", {
    city_id: cityId,
    closed_roads: closedRoads,
    vehicle_multiplier: vehicleMultiplier,
    proposed_roads: proposedRoads,
  });

export const findEmergencyRoute = (
  cityId,
  fromLat,
  fromLon,
  toType,
  avoidEdgeIds
) =>
  postJson("/api/route/emergency", {
    city_id: cityId,
    from_lat: fromLat,
    from_lon: fromLon,
    to_type: toType,
    avoid_edge_ids: avoidEdgeIds,
  });

export const runEvacuationSim = (
  cityId,
  floodedEdgeIds,
  closedEdgeIds,
  floodFeatures
) =>
  postJson("/api/simulate/evacuation", {
    city_id: cityId,
    flooded_edge_ids: floodedEdgeIds,
    closed_edge_ids: closedEdgeIds,
    flood_features: floodFeatures,
  });

export const askAiAssistant = (cityId, message, language = "en") =>
  postJson("/api/assistant", {
    city_id: cityId,
    message,
    language,
  });

export const fetchAirQuality = (cityId) =>
  getJson(`/api/city/${encodeURIComponent(cityId)}/air-quality`);

export const fetchHeatIsland = (cityId) =>
  getJson(`/api/city/${encodeURIComponent(cityId)}/heat-island`);

export const fetchPopulation = (cityId, year = 2026) =>
  getJson(`/api/city/${encodeURIComponent(cityId)}/population?year=${year}`);

export const fetchSimulations = (cityId) =>
  getJson(
    `/api/simulations${
      cityId ? `?city_id=${encodeURIComponent(cityId)}` : ""
    }`
  );

export const getSimulationPdfUrl = (simId) =>
  `${API_BASE}/api/report/${encodeURIComponent(simId)}`;

export const getCityPdfUrl = (cityId) =>
  `${API_BASE}/api/report/city/${encodeURIComponent(cityId)}`;

export function subscribeCityProgress(cityId, onUpdate, onError) {
  const es = new EventSource(
    `${API_BASE}/api/city/${encodeURIComponent(cityId)}/stream`
  );

  es.onmessage = (event) => {
    try {
      const payload = JSON.parse(event.data);
      onUpdate(payload);

      if (payload.status === "ready" || payload.status === "failed") {
        es.close();
      }
    } catch (e) {
      onError?.(e);
    }
  };

  es.onerror = () => {
    es.close();
    onError?.(new Error("Lost connection to generation stream."));
  };

  return () => es.close();
}
