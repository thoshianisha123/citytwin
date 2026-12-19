import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Camera,
  CloudRain,
  Droplets,
  FileDown,
  Flame,
  GitCompare,
  Hospital,
  Info,
  Layers,
  Navigation,
  Route,
  School,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trees,
  Wind,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  fetchAirQuality,
  fetchCityData,
  fetchCityWeather,
  fetchHeatIsland,
  fetchPopulation,
  findEmergencyRoute,
  getCityPdfUrl,
  getSimulationPdfUrl,
  runEvacuationSim,
  runFloodSim,
  runTrafficSim,
} from "../api/client";
import CityMap3D from "../components/CityMap3D";
import AiChatWidget from "../components/AiChatWidget";
import TimeSlider from "../components/TimeSlider";
import ArExplorerOverlay from "../components/ArExplorerOverlay";

export default function Dashboard({ cityId, onBack, onOpenCompare, onOpenAbout }) {
  const [cityData, setCityData] = useState(null);
  const [weather, setWeather] = useState(null);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState("flood"); // flood | traffic | emergency | evac | propose | layers
  const [mapMode, setMapMode] = useState("explore");
  const [showArModal, setShowArModal] = useState(false);

  const [layers, setLayers] = useState({
    buildings: true,
    roads: true,
    water: true,
    facilities: true,
    flood: false,
    traffic: false,
    airQuality: false,
    heatIsland: false,
    population: false,
  });

  // Flood
  const [rainfall, setRainfall] = useState(85);
  const [duration, setDuration] = useState(4);
  const [riverRise, setRiverRise] = useState(0.8);
  const [floodResult, setFloodResult] = useState(null);
  const [floodLoading, setFloodLoading] = useState(false);

  // Traffic
  const [closedEdges, setClosedEdges] = useState([]);
  const [vehicleMult, setVehicleMult] = useState(1.3);
  const [trafficResult, setTrafficResult] = useState(null);
  const [trafficLoading, setTrafficLoading] = useState(false);

  // Emergency Route & Mass Evacuation Twin
  const [routeType, setRouteType] = useState("hospital");
  const [avoidHazards, setAvoidHazards] = useState(true);
  const [routeResult, setRouteResult] = useState(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [evacResult, setEvacResult] = useState(null);
  const [evacLoading, setEvacLoading] = useState(false);

  // Proposal Studio (AR City Explorer)
  const [proposedHeight, setProposedHeight] = useState(32);
  const [proposedBuildings, setProposedBuildings] = useState([]);
  const [proposedParks, setProposedParks] = useState([]);
  const [proposedRoads, setProposedRoads] = useState([]);
  const [pendingRoadStart, setPendingRoadStart] = useState(null);

  // Environmental & Population
  const [aqResult, setAqResult] = useState(null);
  const [heatResult, setHeatResult] = useState(null);
  const [popYear, setPopYear] = useState(2026);
  const [popResult, setPopResult] = useState(null);
  const [latestSimId, setLatestSimId] = useState(null);
  const [simError, setSimError] = useState("");

  useEffect(() => {
    fetchCityData(cityId)
      .then(setCityData)
      .catch((err) => setError(err.message));
    fetchCityWeather(cityId).then(setWeather).catch(() => {});
  }, [cityId]);

  async function handleRunFlood() {
    setSimError("");
    setFloodLoading(true);
    try {
      const res = await runFloodSim(cityId, rainfall, duration, riverRise);
      setFloodResult(res);
      setLayers((p) => ({ ...p, flood: true }));
      if (res.sim_id) setLatestSimId(res.sim_id);
    } catch (err) {
      setSimError(err.message);
    } finally {
      setFloodLoading(false);
    }
  }

  async function handleRunTraffic(customClosedIds = null) {
    setSimError("");
    setTrafficLoading(true);
    try {
      const ids = customClosedIds || closedEdges.map((e) => e.edge_id);
      const res = await runTrafficSim(cityId, ids, vehicleMult, proposedRoads);
      setTrafficResult(res);
      setLayers((p) => ({ ...p, traffic: true }));
      if (res.sim_id) setLatestSimId(res.sim_id);
    } catch (err) {
      setSimError(err.message);
    } finally {
      setTrafficLoading(false);
    }
  }

  async function handleRunEvacuation() {
    setSimError("");
    setEvacLoading(true);
    try {
      const res = await runEvacuationSim(
        cityId,
        floodResult?.flooded_edge_ids || [],
        closedEdges.map((e) => e.edge_id),
        floodResult?.flood_geojson?.features || []
      );
      setEvacResult(res);
      if (res.sim_id) setLatestSimId(res.sim_id);
    } catch (err) {
      setSimError(err.message);
    } finally {
      setEvacLoading(false);
    }
  }

  function handlePlaceProposal(lat, lon) {
    if (mapMode === "propose_building") {
      setProposedBuildings((prev) => [
        ...prev,
        { id: Date.now(), name: `Proposed Tower #${prev.length + 1}`, lat, lon, height: proposedHeight },
      ]);
    } else if (mapMode === "propose_park") {
      setProposedParks((prev) => [
        ...prev,
        { id: Date.now(), name: `Proposed Green Park #${prev.length + 1}`, lat, lon },
      ]);
    } else if (mapMode === "propose_road") {
      if (!pendingRoadStart) {
        setPendingRoadStart({ lat, lon });
      } else {
        setProposedRoads((prev) => [
          ...prev,
          {
            id: Date.now(),
            name: `Proposed Bypass #${prev.length + 1}`,
            from_lat: pendingRoadStart.lat,
            from_lon: pendingRoadStart.lon,
            to_lat: lat,
            to_lon: lon,
          },
        ]);
        setPendingRoadStart(null);
      }
    }
  }

  function handleToggleRoadClose(edgeId, name) {
    setClosedEdges((prev) => {
      const exists = prev.some((x) => x.edge_id === edgeId);
      if (exists) return prev.filter((x) => x.edge_id !== edgeId);
      return [...prev, { edge_id: edgeId, name: name || edgeId }];
    });
  }

  function handleCloseBridges() {
    const bridges = (cityData?.roads?.features || [])
      .filter((f) => f.properties?.bridge)
      .slice(0, 8)
      .map((f) => ({
        edge_id: f.properties.edge_id,
        name: f.properties.name || "Bridge",
      }));
    if (!bridges.length) {
      setSimError("No bridge tags found; click any road on the map instead.");
      return;
    }
    setClosedEdges(bridges);
  }

  async function handleDispatchRoute(lat, lon) {
    setSimError("");
    setRouteLoading(true);
    try {
      const avoid = avoidHazards
        ? [
            ...closedEdges.map((e) => e.edge_id),
            ...(floodResult?.flooded_edge_ids || []),
          ]
        : [];
      const res = await findEmergencyRoute(cityId, lat, lon, routeType, avoid);
      setRouteResult(res);
    } catch (err) {
      setSimError(err.message);
    } finally {
      setRouteLoading(false);
    }
  }

  async function toggleEnvLayer(key) {
    const nextVal = !layers[key];
    setLayers((p) => ({ ...p, [key]: nextVal }));
    if (!nextVal) return;

    try {
      if (key === "airQuality" && !aqResult) {
        setAqResult(await fetchAirQuality(cityId));
      } else if (key === "heatIsland" && !heatResult) {
        setHeatResult(await fetchHeatIsland(cityId));
      } else if (key === "population" && !popResult) {
        setPopResult(await fetchPopulation(cityId, popYear));
      }
    } catch (err) {
      setSimError(err.message);
    }
  }

  async function handleYearChange(y) {
    setPopYear(y);
    setLayers((p) => ({ ...p, population: true }));
    try {
      setPopResult(await fetchPopulation(cityId, y));
    } catch (err) {
      setSimError(err.message);
    }
  }

  function handleApplyAiResults(results) {
    if (results.flood) {
      setFloodResult(results.flood);
      setLayers((p) => ({ ...p, flood: true }));
      setActiveTab("flood");
    }
    if (results.traffic) {
      setTrafficResult(results.traffic);
      setLayers((p) => ({ ...p, traffic: true }));
      setActiveTab("traffic");
    }
    if (results.route) {
      setRouteResult(results.route);
      setActiveTab("emergency");
    }
    if (results.aq) {
      setAqResult(results.aq);
      setLayers((p) => ({ ...p, airQuality: true }));
    }
  }

  if (error) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-slate-950 text-red-300">
        <p>{error}</p>
        <button onClick={onBack} className="rounded-lg bg-slate-800 px-4 py-2 text-sm text-white">
          Back
        </button>
      </div>
    );
  }

  if (!cityData) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-950 text-slate-300">
        Loading 3D Digital Twin...
      </div>
    );
  }

  const { city } = cityData;
  const stats = city.stats || {};
  const pdfUrl = latestSimId ? getSimulationPdfUrl(latestSimId) : getCityPdfUrl(cityId);

  return (
    <div className="flex h-screen flex-col bg-slate-950 text-slate-100">
      {/* Top Navbar */}
      <header className="flex h-14 items-center justify-between border-b border-slate-800 bg-slate-900/95 px-4">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Cities
          </button>
          <div>
            <h1 className="text-sm font-bold text-white">{city.name} Digital Twin</h1>
            <p className="max-w-md truncate text-[11px] text-slate-400">
              {city.display_name} · {city.radius_km} km
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {weather?.temperature_c != null && (
            <span className="hidden rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1 text-[11px] text-slate-300 lg:inline">
              Live: {weather.temperature_c}°C · Rain {weather.rain_mm_hr} mm/hr
            </span>
          )}
          <button
            onClick={() => setShowArModal(true)}
            className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-cyan-500 to-emerald-400 px-3 py-1.5 text-xs font-bold text-slate-950 shadow-lg hover:opacity-90"
          >
            <Camera className="h-3.5 w-3.5" /> AR View
          </button>
          <button
            onClick={() => onOpenCompare(city.name)}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            <GitCompare className="h-3.5 w-3.5 text-sky-400" /> Compare
          </button>
          <a
            href={pdfUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-2.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
          >
            <FileDown className="h-3.5 w-3.5" /> PDF
          </a>
          <button
            onClick={onOpenAbout}
            title="Data Sources & Attributions"
            className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:bg-slate-800"
          >
            <Info className="h-4 w-4" />
          </button>
        </div>
      </header>

      {city.warnings?.length > 0 && (
        <div className="flex items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-xs text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>{city.warnings.join(" ")}</span>
        </div>
      )}

      {simError && (
        <div className="flex items-center justify-between border-b border-red-500/30 bg-red-500/10 px-4 py-1.5 text-xs text-red-200">
          <span>{simError}</span>
          <button onClick={() => setSimError("")} className="underline">Dismiss</button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {/* Left Sidebar */}
        <aside className="flex w-72 shrink-0 flex-col border-r border-slate-800 bg-slate-900/85">
          <div className="grid grid-cols-3 border-b border-slate-800 text-[11px] font-medium">
            {[
              { id: "flood", label: "Flood", icon: CloudRain },
              { id: "traffic", label: "Traffic", icon: Route },
              { id: "emergency", label: "Route", icon: Navigation },
              { id: "evac", label: "Evacuate", icon: ShieldCheck },
              { id: "propose", label: "AR / Plan", icon: Sparkles },
              { id: "layers", label: "Layers", icon: Layers },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  setActiveTab(t.id);
                  setPendingRoadStart(null);
                  setMapMode(
                    t.id === "emergency"
                      ? "emergency"
                      : t.id === "traffic"
                      ? "close_road"
                      : t.id === "propose"
                      ? "propose_building"
                      : "explore"
                  );
                }}
                className={`flex items-center justify-center gap-1.5 border-b-2 py-2.5 transition ${
                  activeTab === t.id
                    ? "border-sky-400 bg-slate-950/60 text-sky-400"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <t.icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-4 text-xs">
            {activeTab === "flood" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">DEM Flood Simulation</span>
                  {weather && (
                    <button
                      onClick={() => setRainfall(Math.max(20, Math.round(weather.rain_mm_hr || 45)))}
                      className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-sky-300 hover:bg-slate-700"
                    >
                      Use Live Rain
                    </button>
                  )}
                </div>
                <div>
                  <div className="flex justify-between text-slate-300">
                    <span>Rainfall Intensity</span>
                    <b className="text-sky-400">{rainfall} mm/hr</b>
                  </div>
                  <input type="range" min={10} max={200} step={5} value={rainfall} onChange={(e) => setRainfall(Number(e.target.value))} className="mt-1 w-full accent-sky-500" />
                </div>
                <div>
                  <div className="flex justify-between text-slate-300">
                    <span>Duration</span>
                    <b className="text-sky-400">{duration} hrs</b>
                  </div>
                  <input type="range" min={1} max={24} step={1} value={duration} onChange={(e) => setDuration(Number(e.target.value))} className="mt-1 w-full accent-sky-500" />
                </div>
                <div>
                  <div className="flex justify-between text-slate-300">
                    <span>River / Canal Rise</span>
                    <b className="text-sky-400">{riverRise} m</b>
                  </div>
                  <input type="range" min={0} max={4} step={0.2} value={riverRise} onChange={(e) => setRiverRise(Number(e.target.value))} className="mt-1 w-full accent-sky-500" />
                </div>
                <button
                  onClick={handleRunFlood}
                  disabled={floodLoading}
                  className="w-full rounded-xl bg-sky-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  {floodLoading ? "Simulating Runoff..." : "Run Flood Simulation"}
                </button>
              </div>
            )}

            {activeTab === "traffic" && (
              <div className="space-y-4">
                <div className="font-semibold text-slate-200">Traffic What-If Analysis</div>
                <div className="flex gap-1.5">
                  <button
                    onClick={() => setMapMode((m) => (m === "close_road" ? "explore" : "close_road"))}
                    className={`flex-1 rounded-lg px-2.5 py-2 text-[11px] font-medium ${
                      mapMode === "close_road" ? "bg-rose-500 text-white" : "bg-slate-800 text-slate-200"
                    }`}
                  >
                    {mapMode === "close_road" ? "Click Map Active" : "Click Roads to Close"}
                  </button>
                  <button
                    onClick={handleCloseBridges}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-2 text-[11px] text-amber-300 hover:bg-slate-700"
                  >
                    Close Bridges
                  </button>
                </div>
                {floodResult?.flooded_edge_ids?.length > 0 && (
                  <button
                    onClick={() =>
                      setClosedEdges(
                        floodResult.flooded_edge_ids.slice(0, 35).map((id) => ({
                          edge_id: id,
                          name: `Flooded Seg ${id.slice(0, 8)}`,
                        }))
                      )
                    }
                    className="w-full rounded-lg border border-sky-500/40 bg-sky-500/10 py-1.5 text-[11px] text-sky-300 hover:bg-sky-500/20"
                  >
                    Block {floodResult.flooded_edge_ids.length} Flooded Roads
                  </button>
                )}
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                  <div className="flex items-center justify-between text-slate-400">
                    <span>Closed Roads ({closedEdges.length})</span>
                    {closedEdges.length > 0 && (
                      <button onClick={() => setClosedEdges([])} className="flex items-center gap-1 text-rose-400 hover:underline">
                        <Trash2 className="h-3 w-3" /> Clear
                      </button>
                    )}
                  </div>
                  <div className="mt-1.5 max-h-24 space-y-1 overflow-y-auto">
                    {closedEdges.length === 0 ? (
                      <span className="text-[11px] text-slate-500">Click roads on map or "Close Bridges"</span>
                    ) : (
                      closedEdges.map((e) => (
                        <div key={e.edge_id} className="flex items-center justify-between rounded bg-slate-900 px-2 py-1 text-[11px]">
                          <span className="truncate">{e.name}</span>
                          <button onClick={() => handleToggleRoadClose(e.edge_id, e.name)} className="ml-2 text-rose-400">×</button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                {proposedRoads.length > 0 && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-200">
                    Including <b>{proposedRoads.length}</b> Proposed Road(s) in routing!
                  </div>
                )}
                <div>
                  <div className="flex justify-between text-slate-300">
                    <span>Traffic Volume</span>
                    <b className="text-amber-400">{vehicleMult}x</b>
                  </div>
                  <input type="range" min={0.5} max={2.5} step={0.1} value={vehicleMult} onChange={(e) => setVehicleMult(Number(e.target.value))} className="mt-1 w-full accent-amber-500" />
                </div>
                <button
                  onClick={() => handleRunTraffic()}
                  disabled={trafficLoading}
                  className="w-full rounded-xl bg-amber-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                >
                  {trafficLoading ? "Assigning Flow..." : "Run Traffic Simulation"}
                </button>
              </div>
            )}

            {activeTab === "emergency" && (
              <div className="space-y-4">
                <div className="font-semibold text-slate-200">Emergency Route Planner</div>
                <p className="text-[11px] text-slate-400">
                  Click anywhere on the 3D map to route the fastest ambulance or fire truck around hazards.
                </p>
                <div>
                  <label className="text-slate-300">Target Facility</label>
                  <select value={routeType} onChange={(e) => setRouteType(e.target.value)} className="mt-1 w-full rounded-lg bg-slate-950 px-3 py-2 ring-1 ring-slate-700">
                    <option value="hospital">Nearest Hospital / Clinic</option>
                    <option value="fire_station">Nearest Fire Station</option>
                    <option value="police">Nearest Police Station</option>
                  </select>
                </div>
                <label className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
                  <span>Avoid Flooded &amp; Closed Roads</span>
                  <input type="checkbox" checked={avoidHazards} onChange={(e) => setAvoidHazards(e.target.checked)} className="accent-emerald-500" />
                </label>
                <button
                  onClick={() => setMapMode("emergency")}
                  className={`w-full rounded-lg py-2 text-xs font-semibold ${
                    mapMode === "emergency" ? "bg-emerald-500 text-slate-950" : "bg-slate-800 text-slate-200"
                  }`}
                >
                  {mapMode === "emergency" ? "Map Click Active — Tap Map!" : "Enable Map Click"}
                </button>
                <button
                  onClick={() => handleDispatchRoute(city.lat + 0.018, city.lon - 0.018)}
                  disabled={routeLoading}
                  className="w-full rounded-xl border border-emerald-500/40 bg-emerald-500/15 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
                >
                  {routeLoading ? "Routing..." : "Quick Demo Dispatch"}
                </button>
              </div>
            )}

            {activeTab === "evac" && (
              <div className="space-y-4">
                <div className="font-semibold text-emerald-300">Emergency Evacuation Twin</div>
                <p className="text-[11px] text-slate-400">
                  Simulates mass evacuation corridors from flooded neighborhoods to high-ground dry shelters (schools, hospitals), avoiding submerged roads.
                </p>
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-[11px] text-slate-300">
                  {floodResult
                    ? `Active Flood Data: ${floodResult.metrics.flooded_roads_count} flooded roads will be avoided.`
                    : "Tip: Run Flood Sim first for flood-specific evacuation, or run general city drill now."}
                </div>
                <button
                  onClick={handleRunEvacuation}
                  disabled={evacLoading}
                  className="w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {evacLoading ? "Calculating Safe Shelters..." : "Run Mass Evacuation Twin"}
                </button>
                {evacResult && (
                  <button
                    onClick={() => setEvacResult(null)}
                    className="w-full rounded-lg border border-slate-700 py-1.5 text-[11px] text-slate-400 hover:text-white"
                  >
                    Clear Evacuation Layer
                  </button>
                )}
              </div>
            )}

            {activeTab === "propose" && (
              <div className="space-y-3.5">
                <div className="font-semibold text-cyan-300">AR City Explorer &amp; Planner</div>
                <p className="text-[11px] text-slate-400">
                  Place proposed buildings, parks &amp; bridges on the map, then view them in Live AR!
                </p>

                <div className="grid grid-cols-1 gap-1.5">
                  <button
                    onClick={() => { setPendingRoadStart(null); setMapMode("propose_building"); }}
                    className={`flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold ${
                      mapMode === "propose_building" ? "bg-cyan-500 text-slate-950" : "bg-slate-800 text-slate-200"
                    }`}
                  >
                    <Building2 className="h-4 w-4" /> Place Proposed Building
                  </button>
                  <button
                    onClick={() => { setPendingRoadStart(null); setMapMode("propose_park"); }}
                    className={`flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold ${
                      mapMode === "propose_park" ? "bg-emerald-500 text-slate-950" : "bg-slate-800 text-slate-200"
                    }`}
                  >
                    <Trees className="h-4 w-4" /> Place Proposed Green Park
                  </button>
                  <button
                    onClick={() => { setPendingRoadStart(null); setMapMode("propose_road"); }}
                    className={`flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold ${
                      mapMode === "propose_road" ? "bg-amber-400 text-slate-950" : "bg-slate-800 text-slate-200"
                    }`}
                  >
                    <Route className="h-4 w-4" /> Draw Proposed Road / Bridge
                  </button>
                </div>

                {mapMode === "propose_building" && (
                  <div>
                    <div className="flex justify-between text-slate-300">
                      <span>Proposed Height</span>
                      <b className="text-cyan-400">{proposedHeight} m</b>
                    </div>
                    <input type="range" min={12} max={80} step={4} value={proposedHeight} onChange={(e) => setProposedHeight(Number(e.target.value))} className="mt-1 w-full accent-cyan-400" />
                  </div>
                )}

                {proposedRoads.length > 0 && (
                  <button
                    onClick={() => {
                      setActiveTab("traffic");
                      handleRunTraffic();
                    }}
                    className="w-full rounded-lg border border-amber-400/50 bg-amber-400/15 py-2 text-[11px] font-semibold text-amber-300 hover:bg-amber-400/25"
                  >
                    Test New Bridge Traffic Impact →
                  </button>
                )}

                <button
                  onClick={() => setShowArModal(true)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-400 py-2.5 text-xs font-bold text-slate-950 shadow-lg hover:opacity-90"
                >
                  <Camera className="h-4 w-4" /> Launch Live Camera AR View
                </button>

                {(proposedBuildings.length + proposedParks.length + proposedRoads.length > 0) && (
                  <button
                    onClick={() => {
                      setProposedBuildings([]);
                      setProposedParks([]);
                      setProposedRoads([]);
                      setPendingRoadStart(null);
                    }}
                    className="flex w-full items-center justify-center gap-1 rounded-lg border border-slate-800 py-1.5 text-[11px] text-rose-400 hover:bg-slate-800"
                  >
                    <Trash2 className="h-3 w-3" /> Clear All Proposals
                  </button>
                )}
              </div>
            )}

            {activeTab === "layers" && (
              <div className="space-y-2">
                <div className="mb-2 font-semibold text-slate-200">Base &amp; Environmental Layers</div>
                {[
                  { key: "buildings", label: "3D Buildings", asyncLoad: false },
                  { key: "roads", label: "Road Network", asyncLoad: false },
                  { key: "water", label: "Rivers & Lakes", asyncLoad: false },
                  { key: "facilities", label: "Critical Facilities", asyncLoad: false },
                  { key: "flood", label: "Flood Overlay", asyncLoad: false },
                  { key: "traffic", label: "Traffic Congestion", asyncLoad: false },
                  { key: "airQuality", label: "Air Quality (AQI)", asyncLoad: true },
                  { key: "heatIsland", label: "Urban Heat Island (LST)", asyncLoad: true },
                  { key: "population", label: "3D Population Grid", asyncLoad: true },
                ].map((item) => (
                  <label key={item.key} className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2">
                    <span>{item.label}</span>
                    <input
                      type="checkbox"
                      checked={layers[item.key]}
                      onChange={() =>
                        item.asyncLoad
                          ? toggleEnvLayer(item.key)
                          : setLayers((p) => ({ ...p, [item.key]: !p[item.key] }))
                      }
                      className="accent-sky-500"
                    />
                  </label>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* Center 3D Map */}
        <main className="relative flex-1">
          <CityMap3D
            cityData={cityData}
            layers={layers}
            floodResult={floodResult}
            trafficResult={trafficResult}
            routeResult={routeResult}
            evacResult={evacResult}
            aqResult={aqResult}
            heatResult={heatResult}
            popResult={popResult}
            proposedBuildings={proposedBuildings}
            proposedParks={proposedParks}
            proposedRoads={proposedRoads}
            pendingRoadStart={pendingRoadStart}
            mapMode={mapMode}
            closedEdgeIds={closedEdges.map((e) => e.edge_id)}
            onToggleRoadClose={handleToggleRoadClose}
            onMapPickPoint={handleDispatchRoute}
            onPlaceProposal={handlePlaceProposal}
          />

          <TimeSlider
            year={popYear}
            onChangeYear={handleYearChange}
            popResult={popResult}
            enabled={layers.population}
            onToggle={() => toggleEnvLayer("population")}
          />

          <AiChatWidget
            cityId={cityId}
            cityName={city.name}
            onApplyResults={handleApplyAiResults}
          />
        </main>

        {/* Right Panel */}
        <aside className="w-80 shrink-0 overflow-y-auto border-l border-slate-800 bg-slate-900/85 p-4 text-xs">
          {activeTab === "evac" && evacResult ? (
            <div className="space-y-4">
              <h2 className="font-semibold uppercase tracking-wider text-emerald-400">
                Evacuation Twin Results
              </h2>
              <div className="grid grid-cols-2 gap-2">
                <MetricCard icon={ShieldCheck} label="Evacuees" value={evacResult.metrics.total_evacuees.toLocaleString()} sub={`${evacResult.metrics.zones_evacuated} zones`} />
                <MetricCard icon={Navigation} label="Avg Evac ETA" value={`${evacResult.metrics.avg_evacuation_min} min`} sub={`Max ${evacResult.metrics.max_evacuation_min}m`} />
                <MetricCard icon={School} label="Safe Shelters" value={evacResult.metrics.safe_shelters_used} sub="Dry high ground" />
                <MetricCard icon={AlertTriangle} label="Chokepoints" value={evacResult.metrics.chokepoints_count} sub={`${evacResult.metrics.corridors_needing_clearance} need clear`} />
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                <div className="mb-2 font-semibold text-emerald-300">Safe Shelter Assignments</div>
                <div className="max-h-48 space-y-2 overflow-y-auto">
                  {evacResult.shelters?.map((s, idx) => (
                    <div key={idx} className="flex items-center justify-between border-b border-slate-800/70 pb-1.5 text-[11px]">
                      <div>
                        <div className="font-medium text-slate-200">{s.name}</div>
                        <div className="text-[10px] text-slate-500">Elev: {s.elev_m}m · {s.amenity}</div>
                      </div>
                      <span className="font-bold text-emerald-400">{s.assigned_evacuees} ppl</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : activeTab === "propose" ? (
            <div className="space-y-4">
              <h2 className="font-semibold uppercase tracking-wider text-cyan-400">
                Urban Proposal Summary
              </h2>
              <div className="grid grid-cols-2 gap-2">
                <MetricCard icon={Building2} label="New Buildings" value={proposedBuildings.length} sub="3D planned" />
                <MetricCard icon={Trees} label="Green Parks" value={proposedParks.length} sub={`-${(proposedParks.length * 1.8).toFixed(1)}°C heat`} />
                <MetricCard icon={Route} label="New Bridges" value={proposedRoads.length} sub="Network links" />
                <MetricCard icon={Camera} label="AR Mode" value="Ready" sub="WebGL + Cam" />
              </div>
              <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-3 text-[11px] text-cyan-100">
                Click the map to place structures, then hit <b>Launch Live Camera AR View</b> to inspect your city proposal in augmented reality!
              </div>
            </div>
          ) : activeTab === "flood" && floodResult ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold uppercase tracking-wider text-sky-400">Flood Impact Results</h2>
                <span className="text-[10px] text-slate-400">{floodResult.dem_source}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <MetricCard icon={Droplets} label="Area Flooded" value={`${floodResult.metrics.flooded_area_km2} km²`} sub={`Max ${floodResult.metrics.max_depth_m}m`} />
                <MetricCard icon={Building2} label="Buildings Hit" value={floodResult.metrics.buildings_affected} sub="At risk" />
                <MetricCard icon={Route} label="Roads Flooded" value={`${floodResult.metrics.roads_affected_km} km`} sub={`${floodResult.metrics.flooded_roads_count} segs`} />
                <MetricCard icon={Hospital} label="Pop at Risk" value={floodResult.metrics.estimated_population_at_risk.toLocaleString()} sub={`${floodResult.metrics.facilities_at_risk_count} facilities`} />
              </div>
              <div className="h-40 rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={[
                    { name: "Bldgs/10", val: Math.round(floodResult.metrics.buildings_affected / 10) },
                    { name: "Roads km", val: Math.round(floodResult.metrics.roads_affected_km) },
                    { name: "Facilities", val: floodResult.metrics.facilities_at_risk_count },
                  ]}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="name" stroke="#94a3b8" fontSize={10} />
                    <YAxis stroke="#94a3b8" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155" }} />
                    <Bar dataKey="val" fill="#38bdf8" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              {floodResult.facilities_at_risk?.length > 0 && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                  <div className="mb-2 font-semibold text-rose-300">
                    Critical Facilities Flooded ({floodResult.facilities_at_risk.length})
                  </div>
                  <div className="max-h-36 space-y-1.5 overflow-y-auto">
                    {floodResult.facilities_at_risk.map((f, i) => (
                      <div key={i} className="flex justify-between text-[11px]">
                        <span className="truncate text-slate-200">{f.name}</span>
                        <span className="ml-2 shrink-0 text-sky-400">{f.depth_m}m</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : activeTab === "traffic" && trafficResult ? (
            <div className="space-y-4">
              <h2 className="font-semibold uppercase tracking-wider text-amber-400">Traffic Impact Results</h2>
              <div className="grid grid-cols-2 gap-2">
                <MetricCard icon={Route} label="Before" value={`${trafficResult.metrics.avg_travel_time_before_min}m`} sub="Avg trip" />
                <MetricCard icon={Route} label="After" value={`${trafficResult.metrics.avg_travel_time_after_min}m`} sub={`${trafficResult.metrics.delay_pct >= 0 ? "+" : ""}${trafficResult.metrics.delay_pct}% change`} />
              </div>
              <div className="h-40 rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={[
                    { name: "Before (min)", val: trafficResult.metrics.avg_travel_time_before_min },
                    { name: "After (min)", val: trafficResult.metrics.avg_travel_time_after_min },
                  ]}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="name" stroke="#94a3b8" fontSize={10} />
                    <YAxis stroke="#94a3b8" fontSize={10} />
                    <Tooltip contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155" }} />
                    <Bar dataKey="val" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              {trafficResult.most_affected_roads?.length > 0 && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                  <div className="mb-2 font-semibold text-amber-300">Top Bottleneck Roads</div>
                  <div className="space-y-1.5">
                    {trafficResult.most_affected_roads.map((r, i) => (
                      <div key={i} className="flex justify-between text-[11px]">
                        <span className="truncate text-slate-200">{r.name}</span>
                        <span className="ml-2 shrink-0 text-rose-400">V/C {r.vc_ratio}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : activeTab === "emergency" && routeResult ? (
            <div className="space-y-3">
              <h2 className="font-semibold uppercase tracking-wider text-emerald-400">Emergency Dispatch Route</h2>
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                <div className="text-sm font-bold text-white">{routeResult.target_facility.name}</div>
                <div className="mt-1 text-[11px] uppercase text-emerald-300">
                  {routeResult.target_facility.amenity.replace("_", " ")}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <MetricCard icon={Navigation} label="Safe ETA" value={`${routeResult.eta_min} min`} sub={`${routeResult.distance_km} km`} />
                <MetricCard icon={ShieldAlert} label="Hazards Avoided" value={routeResult.avoided_hazards_count} sub={routeResult.baseline_eta_min ? `Normal ${routeResult.baseline_eta_min}m` : ""} />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <h2 className="font-semibold uppercase tracking-wider text-slate-400">Extracted Urban Metrics</h2>
              <div className="grid grid-cols-2 gap-2">
                <MetricCard icon={Building2} label="Buildings" value={stats.buildings_count ?? 0} sub={`Avg ${stats.avg_height_m ?? 0}m`} />
                <MetricCard icon={Route} label="Roads" value={`${stats.total_road_km ?? 0} km`} sub={`${stats.bridges_count ?? 0} bridges`} />
                <MetricCard icon={Hospital} label="Hospitals" value={stats.hospitals_count ?? 0} sub="Medical" />
                <MetricCard icon={School} label="Schools" value={stats.schools_count ?? 0} sub="Education" />
                <MetricCard icon={ShieldAlert} label="Fire & Police" value={(stats.fire_stations_count ?? 0) + (stats.police_count ?? 0)} sub="Emergency" />
                <MetricCard icon={Droplets} label="Water Bodies" value={stats.water_features_count ?? 0} sub="OSM Hydro" />
              </div>

              {aqResult && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                  <div className="flex items-center gap-1.5 font-semibold text-purple-300">
                    <Wind className="h-3.5 w-3.5" /> Live Air Quality ({aqResult.source})
                  </div>
                  <div className="mt-1.5 text-slate-300">
                    US AQI: <b>{aqResult.current.us_aqi}</b> · PM2.5: <b>{aqResult.current.pm2_5} µg/m³</b>
                  </div>
                </div>
              )}

              {heatResult && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                  <div className="flex items-center gap-1.5 font-semibold text-orange-300">
                    <Flame className="h-3.5 w-3.5" /> Urban Heat Island
                  </div>
                  <div className="mt-1.5 text-slate-300">
                    Max LST: <b>{heatResult.max_lst_c}°C</b> · Avg NDVI: <b>{heatResult.avg_ndvi}</b>
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {showArModal && (
        <ArExplorerOverlay
          cityData={cityData}
          proposedBuildings={proposedBuildings}
          proposedParks={proposedParks}
          proposedRoads={proposedRoads}
          floodResult={floodResult}
          evacResult={evacResult}
          onClose={() => setShowArModal(false)}
        />
      )}
    </div>
  );
}

function MetricCard({ icon: Icon, label, value, sub }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
      <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
        <Icon className="h-3.5 w-3.5 text-sky-400" />
        <span>{label}</span>
      </div>
      <div className="mt-1 text-base font-bold text-white">{value}</div>
      <div className="text-[10px] text-slate-500">{sub}</div>
    </div>
  );
}