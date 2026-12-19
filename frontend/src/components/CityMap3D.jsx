import React, { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { GeoJsonLayer, ScatterplotLayer, TextLayer } from "@deck.gl/layers";

const MAP_STYLES = {
  dark: "https://tiles.openfreemap.org/styles/dark",
  clean: "https://tiles.openfreemap.org/styles/positron",
  street: "https://tiles.openfreemap.org/styles/liberty",
};

const AWS_TERRARIUM_TILES =
  "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

const BUILDING_COLORS = {
  residential: [148, 163, 184, 230],
  commercial: [56, 189, 248, 235],
  industrial: [250, 204, 21, 225],
  civic: [192, 132, 252, 235],
  general: [176, 190, 207, 220],
};

const FACILITY_COLORS = {
  hospital: [244, 63, 94, 250],
  clinic: [251, 113, 133, 250],
  fire_station: [249, 115, 22, 250],
  police: [59, 130, 246, 250],
  school: [16, 185, 129, 250],
};

function makeProposedBuildingFc(items) {
  const d = 0.00024;
  return {
    type: "FeatureCollection",
    features: items.map((b) => ({
      type: "Feature",
      properties: { name: b.name, height: b.height },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [b.lon - d, b.lat - d],
          [b.lon + d, b.lat - d],
          [b.lon + d, b.lat + d],
          [b.lon - d, b.lat + d],
          [b.lon - d, b.lat - d],
        ]],
      },
    })),
  };
}

export default function CityMap3D({
  cityData,
  layers,
  floodResult,
  trafficResult,
  routeResult,
  evacResult,
  aqResult,
  heatResult,
  popResult,
  proposedBuildings = [],
  proposedParks = [],
  proposedRoads = [],
  pendingRoadStart = null,
  mapMode = "explore",
  closedEdgeIds = [],
  onToggleRoadClose,
  onMapPickPoint,
  onPlaceProposal,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const overlayRef = useRef(null);
  const mapModeRef = useRef(mapMode);
  const pickPointRef = useRef(onMapPickPoint);
  const proposePointRef = useRef(onPlaceProposal);

  const [hoverInfo, setHoverInfo] = useState(null);
  const [pulsePhase, setPulsePhase] = useState(1.0);
  const [is3D, setIs3D] = useState(true);
  const [mapTheme, setMapTheme] = useState("dark");
  const [showLabels, setShowLabels] = useState(true);

  mapModeRef.current = mapMode;
  pickPointRef.current = onMapPickPoint;
  proposePointRef.current = onPlaceProposal;

  const city = cityData?.city;

  const facilityLabels = useMemo(() => {
    const feats = cityData?.facilities?.features || [];
    const picked = [];
    for (const f of feats) {
      const coords = f.geometry?.coordinates;
      const name = f.properties?.name;
      if (!coords || !name) continue;
      if (picked.some((p) => (p.lon - coords[0]) ** 2 + (p.lat - coords[1]) ** 2 < 0.012 ** 2)) {
        continue;
      }
      picked.push({
        lon: coords[0],
        lat: coords[1],
        name: name.slice(0, 20),
        amenity: f.properties.amenity || "hospital",
      });
      if (picked.length >= 6) break;
    }
    return picked;
  }, [cityData?.facilities]);

  const floodLabels = useMemo(() => {
    const list = floodResult?.flood_hotspots || [];
    const spaced = [];
    for (const h of list) {
      if (spaced.some((p) => (p.lon - h.lon) ** 2 + (p.lat - h.lat) ** 2 < 0.015 ** 2)) continue;
      spaced.push(h);
      if (spaced.length >= 3) break;
    }
    return spaced;
  }, [floodResult]);

  useEffect(() => {
    const needsPulse =
      (layers.flood && floodResult?.flood_geojson?.features?.length) ||
      evacResult?.evacuation_routes_geojson?.features?.length;
    if (!needsPulse) return;
    let t = 0;
    const id = setInterval(() => {
      t += 0.25;
      setPulsePhase(0.85 + 0.15 * Math.sin(t));
    }, 140);
    return () => clearInterval(id);
  }, [layers.flood, floodResult, evacResult]);

  useEffect(() => {
    if (mapRef.current && floodResult?.flood_geojson?.features?.length) {
      setIs3D(true);
      mapRef.current.flyTo({
        pitch: 56,
        bearing: -22,
        zoom: Math.max(mapRef.current.getZoom(), 13.7),
        duration: 900,
      });
    }
  }, [floodResult]);

  function enhanceMapAppearance(map, theme) {
    if (!map.getSource("aws-terrain")) {
      map.addSource("aws-terrain", {
        type: "raster-dem",
        tiles: [AWS_TERRARIUM_TILES],
        tileSize: 256,
        encoding: "terrarium",
        maxzoom: 15,
      });
      map.setTerrain({ source: "aws-terrain", exaggeration: 1.25 });
    }

    if (theme === "dark") {
      try {
        const style = map.getStyle();
        for (const layer of style?.layers || []) {
          if (layer.type === "symbol" && layer.layout?.["text-field"]) {
            const lid = (layer.id || "").toLowerCase();
            const isRoad = lid.includes("road") || lid.includes("highway") || lid.includes("street");
            map.setPaintProperty(layer.id, "text-color", isRoad ? "#fde047" : "#f8fafc");
            map.setPaintProperty(layer.id, "text-halo-color", "#020617");
            map.setPaintProperty(layer.id, "text-halo-width", 2.0);
          }
        }
      } catch {}
    }
  }

  useEffect(() => {
    if (!containerRef.current || !city) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLES[mapTheme],
      center: [city.lon, city.lat],
      zoom: 13.7,
      pitch: 56,
      bearing: -20,
      antialias: true,
    });

    map.addControl(new maplibregl.NavigationControl(), "bottom-right");

    const overlay = new MapboxOverlay({ interleaved: false, layers: [] });
    map.addControl(overlay);

    map.on("load", () => enhanceMapAppearance(map, mapTheme));
    map.on("click", (e) => {
      if (mapModeRef.current === "emergency" && pickPointRef.current) {
        pickPointRef.current(e.lngLat.lat, e.lngLat.lng);
      } else if (mapModeRef.current.startsWith("propose_") && proposePointRef.current) {
        proposePointRef.current(e.lngLat.lat, e.lngLat.lng);
      }
    });

    mapRef.current = map;
    overlayRef.current = overlay;

    return () => {
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
    };
  }, [city?.city_id]);

  function handleThemeChange(theme) {
    setMapTheme(theme);
    if (!mapRef.current) return;
    mapRef.current.setStyle(MAP_STYLES[theme]);
    mapRef.current.once("style.load", () => enhanceMapAppearance(mapRef.current, theme));
  }

  function toggleCamera3D() {
    if (!mapRef.current) return;
    const next = !is3D;
    setIs3D(next);
    mapRef.current.easeTo({ pitch: next ? 56 : 0, bearing: next ? -20 : 0, duration: 600 });
  }

  useEffect(() => {
    if (!overlayRef.current || !cityData) return;

    const deckLayers = [];
    const closedSet = new Set(closedEdgeIds);
    const floodedBldgSet = new Set(
      layers.flood && floodResult?.flooded_building_ids ? floodResult.flooded_building_ids : []
    );

    if (cityData.study_circle) {
      deckLayers.push(
        new GeoJsonLayer({
          id: "study-circle",
          data: cityData.study_circle,
          stroked: true,
          filled: false,
          getLineColor: [56, 189, 248, 110],
          getLineWidth: 14,
          lineWidthMinPixels: 1.5,
        })
      );
    }

    if (layers.population && popResult?.population_geojson) {
      deckLayers.push(
        new GeoJsonLayer({
          id: "population-3d",
          data: popResult.population_geojson,
          pickable: true,
          extruded: true,
          filled: true,
          stroked: false,
          getElevation: (f) => f.properties.height || 20,
          getFillColor: (f) => [139, 92, 246, Math.min(180, 60 + Math.round((f.properties.population || 0) / 12))],
          onHover: (info) =>
            setHoverInfo(
              info.object
                ? { x: info.x, y: info.y, title: `Population (${popResult.year})`, subtitle: `${info.object.properties.population} residents` }
                : null
            ),
        })
      );
    }

    if (layers.heatIsland && heatResult?.heat_geojson) {
      deckLayers.push(
        new GeoJsonLayer({
          id: "heat-island-layer",
          data: heatResult.heat_geojson,
          pickable: true,
          filled: true,
          stroked: false,
          getFillColor: (f) => {
            const t = f.properties.lst_c || 30;
            if (t >= 35) return [220, 38, 38, 145];
            if (t >= 32) return [249, 115, 22, 130];
            if (t >= 29) return [250, 204, 21, 105];
            return [16, 185, 129, 95];
          },
          onHover: (info) =>
            setHoverInfo(
              info.object
                ? { x: info.x, y: info.y, title: `Surface Temp: ${info.object.properties.lst_c} C`, subtitle: `NDVI: ${info.object.properties.ndvi}` }
                : null
            ),
        })
      );
    }

    if (layers.airQuality && aqResult?.aq_geojson) {
      deckLayers.push(
        new GeoJsonLayer({
          id: "air-quality-layer",
          data: aqResult.aq_geojson,
          pickable: true,
          filled: true,
          stroked: false,
          getFillColor: (f) => {
            const aqi = f.properties.aqi || 70;
            if (aqi >= 130) return [168, 85, 247, 145];
            if (aqi >= 100) return [239, 68, 68, 130];
            return [245, 158, 11, 100];
          },
          onHover: (info) =>
            setHoverInfo(
              info.object
                ? { x: info.x, y: info.y, title: `AQI: ${info.object.properties.aqi}`, subtitle: `PM2.5: ${info.object.properties.pm2_5} ug/m3` }
                : null
            ),
        })
      );
    }

    if (layers.water && cityData.water) {
      deckLayers.push(
        new GeoJsonLayer({
          id: "water-layer",
          data: cityData.water,
          stroked: true,
          filled: true,
          getFillColor: [14, 165, 233, 150],
          getLineColor: [56, 189, 248, 210],
          getLineWidth: 8,
          lineWidthMinPixels: 1.5,
        })
      );
    }

    if (proposedParks.length) {
      deckLayers.push(
        new ScatterplotLayer({
          id: "proposed-parks-layer",
          data: proposedParks,
          pickable: true,
          filled: true,
          stroked: true,
          getPosition: (p) => [p.lon, p.lat, 5],
          getRadius: 150,
          getFillColor: [16, 185, 129, 175],
          getLineColor: [110, 231, 183, 255],
          lineWidthMinPixels: 2,
          onHover: (info) =>
            setHoverInfo(
              info.object ? { x: info.x, y: info.y, title: `${info.object.name} [PROPOSED PARK]`, subtitle: "Est. Cooling: -1.8 C" } : null
            ),
        })
      );
    }

    if (layers.flood && floodResult?.flood_geojson?.features?.length) {
      deckLayers.push(
        new GeoJsonLayer({
          id: "flood-layer",
          data: floodResult.flood_geojson,
          pickable: true,
          extruded: true,
          filled: true,
          stroked: false,
          getElevation: (f) => Math.max(1.8, Math.min((f.properties.depth_m || 0.2) * 3.0, 8.0) * pulsePhase),
          getFillColor: (f) => {
            const d = f.properties.depth_m || 0.1;
            const alpha = Math.round((d >= 0.85 ? 185 : d >= 0.35 ? 140 : 100) * pulsePhase);
            if (d >= 0.85) return [225, 29, 72, alpha];
            if (d >= 0.35) return [37, 99, 235, alpha];
            return [34, 211, 238, alpha];
          },
          material: { ambient: 0.7, diffuse: 0.7, shininess: 72 },
          updateTriggers: { getElevation: [pulsePhase], getFillColor: [pulsePhase] },
          onHover: (info) =>
            setHoverInfo(
              info.object
                ? {
                    x: info.x,
                    y: info.y,
                    title: `Flood Depth: ${info.object.properties.depth_m} m`,
                    subtitle: `Elevation: ${info.object.properties.elev_m} m`,
                  }
                : null
            ),
        })
      );
    }

    const activeRoads =
      layers.traffic && trafficResult?.traffic_geojson
        ? trafficResult.traffic_geojson
        : cityData.roads;

    if ((layers.roads || layers.traffic) && activeRoads) {
      deckLayers.push(
        new GeoJsonLayer({
          id: "roads-layer",
          data: activeRoads,
          pickable: true,
          stroked: true,
          filled: false,
          getLineColor: (f) => {
            const p = f.properties;
            if (p.is_proposed) return [250, 204, 21, 255];
            if (p.is_closed || closedSet.has(p.edge_id)) return [244, 63, 94, 255];
            if (layers.traffic && p.traffic_status) {
              if (p.traffic_status === "severe") return [239, 68, 68, 240];
              if (p.traffic_status === "moderate") return [245, 158, 11, 225];
              return [34, 197, 94, 180];
            }
            if (p.bridge) return [250, 204, 21, 235];
            const hw = p.highway;
            if (["motorway", "trunk", "primary"].includes(hw)) return [251, 146, 60, 215];
            if (["secondary", "tertiary"].includes(hw)) return [56, 189, 248, 160];
            return [100, 116, 139, 95];
          },
          getLineWidth: (f) => {
            const p = f.properties;
            if (p.is_proposed || p.is_closed || closedSet.has(p.edge_id)) return 24;
            if (layers.traffic && p.traffic_status === "severe") return 18;
            const hw = p.highway;
            if (["motorway", "trunk", "primary"].includes(hw)) return 12;
            if (["secondary", "tertiary"].includes(hw)) return 8;
            return 4;
          },
          lineWidthMinPixels: 1.2,
          onClick: (info) => {
            if (info.object && mapModeRef.current === "close_road" && onToggleRoadClose) {
              const p = info.object.properties;
              onToggleRoadClose(p.edge_id, p.name);
            }
          },
          onHover: (info) => {
            if (info.object) {
              const p = info.object.properties;
              const isClosed = p.is_closed || closedSet.has(p.edge_id);
              setHoverInfo({
                x: info.x,
                y: info.y,
                title: `${p.name}${isClosed ? " [CLOSED]" : p.is_proposed ? " [PROPOSED]" : ""}`,
                subtitle: layers.traffic && p.vc_ratio
                  ? `Congestion V/C: ${p.vc_ratio} · ${p.traffic_status.toUpperCase()} · ${p.speed_kph} km/h`
                  : `${p.highway} · ${p.speed_kph} km/h · ${p.lanes} lane(s)${p.bridge ? " · Bridge" : ""}`,
              });
            } else {
              setHoverInfo(null);
            }
          },
        })
      );
    }

    if (proposedRoads.length) {
      deckLayers.push(
        new GeoJsonLayer({
          id: "proposed-roads-layer",
          data: {
            type: "FeatureCollection",
            features: proposedRoads.map((r) => ({
              type: "Feature",
              properties: { name: r.name },
              geometry: { type: "LineString", coordinates: [[r.from_lon, r.from_lat], [r.to_lon, r.to_lat]] },
            })),
          },
          stroked: true,
          filled: false,
          getLineColor: [250, 204, 21, 255],
          getLineWidth: 26,
          lineWidthMinPixels: 5,
        })
      );
    }

    if (pendingRoadStart) {
      deckLayers.push(
        new ScatterplotLayer({
          id: "pending-road-pin",
          data: [{ pos: [pendingRoadStart.lon, pendingRoadStart.lat, 20] }],
          getPosition: (d) => d.pos,
          getFillColor: [250, 204, 21, 255],
          getLineColor: [255, 255, 255, 255],
          stroked: true,
          lineWidthMinPixels: 2,
          radiusMinPixels: 7,
        })
      );
    }

    if (layers.buildings && cityData.buildings) {
      deckLayers.push(
        new GeoJsonLayer({
          id: "buildings-3d",
          data: cityData.buildings,
          pickable: true,
          extruded: true,
          wireframe: false,
          getElevation: (f) => (f.properties.height || 9) * 1.35,
          getFillColor: (f) =>
            floodedBldgSet.has(String(f.properties.id))
              ? [244, 63, 94, 245]
              : BUILDING_COLORS[f.properties.category] || BUILDING_COLORS.general,
          getLineColor: [15, 23, 42, 80],
          material: { ambient: 0.5, diffuse: 0.7, shininess: 32 },
          updateTriggers: { getFillColor: [layers.flood, floodResult] },
          onHover: (info) => {
            if (info.object) {
              const p = info.object.properties;
              const isHit = floodedBldgSet.has(String(p.id));
              setHoverInfo({
                x: info.x,
                y: info.y,
                title: `${p.name || `${p.category.toUpperCase()} Building`}${isHit ? " [FLOOD RISK]" : ""}`,
                subtitle: `Height: ${p.height} m · Type: ${p.building_type}`,
              });
            } else {
              setHoverInfo(null);
            }
          },
        })
      );
    }

    if (proposedBuildings.length) {
      deckLayers.push(
        new GeoJsonLayer({
          id: "proposed-buildings-3d",
          data: makeProposedBuildingFc(proposedBuildings),
          pickable: true,
          extruded: true,
          filled: true,
          stroked: true,
          getElevation: (f) => (f.properties.height || 30) * 1.5,
          getFillColor: [34, 211, 238, 245],
          getLineColor: [255, 255, 255, 220],
        })
      );
    }

    if (evacResult?.evacuation_routes_geojson?.features?.length) {
      deckLayers.push(
        new GeoJsonLayer({
          id: "evacuation-corridors-layer",
          data: evacResult.evacuation_routes_geojson,
          pickable: true,
          stroked: true,
          filled: false,
          getLineColor: (f) =>
            f.properties.needs_clearance
              ? [251, 191, 36, Math.round(255 * pulsePhase)]
              : [16, 185, 129, Math.round(255 * pulsePhase)],
          getLineWidth: 22,
          lineWidthMinPixels: 4,
          updateTriggers: { getLineColor: [pulsePhase] },
          onHover: (info) =>
            setHoverInfo(
              info.object
                ? {
                    x: info.x,
                    y: info.y,
                    title: `Evacuation -> ${info.object.properties.to_shelter}`,
                    subtitle: `${info.object.properties.evacuees} people · ETA ${info.object.properties.eta_min} min`,
                  }
                : null
            ),
        }),
        new ScatterplotLayer({
          id: "evacuation-shelters-layer",
          data: evacResult.shelters_geojson?.features || [],
          pickable: true,
          filled: true,
          stroked: true,
          getPosition: (f) => [...f.geometry.coordinates, 32],
          getRadius: () => 140 * pulsePhase,
          getFillColor: [16, 185, 129, 240],
          getLineColor: [255, 255, 255, 255],
          lineWidthMinPixels: 2.5,
          radiusMinPixels: 9,
          updateTriggers: { getRadius: [pulsePhase] },
        }),
        new TextLayer({
          id: "evacuation-shelter-labels",
          data: (evacResult.shelters_geojson?.features || []).slice(0, 5),
          getPosition: (f) => [...f.geometry.coordinates, 58],
          getText: (f) => `SAFE: ${f.properties.name.slice(0, 16)}`,
          getSize: 11,
          sizeUnits: "pixels",
          getColor: [255, 255, 255, 255],
          background: true,
          getBackgroundColor: [6, 95, 70, 235],
          backgroundPadding: [5, 3],
          billboard: true,
        })
      );
    }

    if (layers.flood && floodResult?.facilities_at_risk?.length) {
      deckLayers.push(
        new ScatterplotLayer({
          id: "critical-flood-rings",
          data: floodResult.facilities_at_risk.slice(0, 10),
          stroked: true,
          filled: true,
          getPosition: (d) => [d.lon, d.lat, 12],
          getRadius: () => 170 * pulsePhase,
          getFillColor: [244, 63, 94, 45],
          getLineColor: [251, 113, 133, 235],
          lineWidthMinPixels: 2.5,
          updateTriggers: { getRadius: [pulsePhase] },
        })
      );
    }

    if (layers.facilities && cityData.facilities?.features?.length) {
      deckLayers.push(
        new ScatterplotLayer({
          id: "facilities-layer",
          data: cityData.facilities.features,
          pickable: true,
          opacity: 0.95,
          stroked: true,
          filled: true,
          radiusMinPixels: 5,
          radiusMaxPixels: 10,
          lineWidthMinPixels: 1.5,
          getPosition: (f) => [...f.geometry.coordinates, 22],
          getRadius: 36,
          getFillColor: (f) => FACILITY_COLORS[f.properties.amenity] || [226, 232, 240, 230],
          getLineColor: [15, 23, 42, 255],
          onHover: (info) =>
            setHoverInfo(
              info.object
                ? {
                    x: info.x,
                    y: info.y,
                    title: info.object.properties.name,
                    subtitle: `Facility: ${info.object.properties.amenity.replace("_", " ").toUpperCase()}`,
                  }
                : null
            ),
        })
      );
    }

    if (showLabels && layers.facilities && facilityLabels.length) {
      deckLayers.push(
        new TextLayer({
          id: "facility-name-labels",
          data: facilityLabels,
          getPosition: (d) => [d.lon, d.lat, 32],
          getText: (d) => d.name,
          getSize: 10.5,
          sizeUnits: "pixels",
          getColor: [248, 250, 252, 255],
          background: true,
          getBackgroundColor: [15, 23, 42, 210],
          backgroundPadding: [4, 2],
          billboard: true,
        })
      );
    }

    if (showLabels && layers.flood && floodLabels.length) {
      deckLayers.push(
        new TextLayer({
          id: "flood-hotspot-labels",
          data: floodLabels,
          getPosition: (d) => [d.lon, d.lat, 55],
          getText: (d) => `CRITICAL: ${d.label}`,
          getSize: 11,
          sizeUnits: "pixels",
          getColor: [255, 255, 255, 255],
          background: true,
          getBackgroundColor: [190, 18, 60, 235],
          backgroundPadding: [5, 3],
          billboard: true,
        })
      );
    }

    if (routeResult?.route_geojson) {
      deckLayers.push(
        new GeoJsonLayer({
          id: "emergency-route-layer",
          data: routeResult.route_geojson,
          stroked: true,
          filled: false,
          getLineColor: [16, 185, 129, 255],
          getLineWidth: 28,
          lineWidthMinPixels: 6,
        }),
        new ScatterplotLayer({
          id: "emergency-endpoints",
          data: [
            { pos: [...routeResult.origin, 30], color: [244, 63, 94, 255] },
            { pos: [...routeResult.target_facility.coordinates, 30], color: [16, 185, 129, 255] },
          ],
          getPosition: (d) => d.pos,
          getFillColor: (d) => d.color,
          getLineColor: [255, 255, 255, 255],
          stroked: true,
          lineWidthMinPixels: 2.5,
          radiusMinPixels: 9,
          getRadius: 75,
        }),
        new TextLayer({
          id: "emergency-route-label",
          data: [{ pos: [...routeResult.target_facility.coordinates, 62], txt: `${routeResult.target_facility.name} (${routeResult.eta_min}m)` }],
          getPosition: (d) => d.pos,
          getText: (d) => d.txt,
          getSize: 12,
          sizeUnits: "pixels",
          getColor: [255, 255, 255, 255],
          background: true,
          getBackgroundColor: [5, 150, 105, 240],
          backgroundPadding: [6, 3],
          billboard: true,
        })
      );
    }

    overlayRef.current.setProps({ layers: deckLayers });
  }, [
    cityData,
    layers,
    floodResult,
    trafficResult,
    routeResult,
    evacResult,
    aqResult,
    heatResult,
    popResult,
    proposedBuildings,
    proposedParks,
    proposedRoads,
    pendingRoadStart,
    closedEdgeIds,
    pulsePhase,
    showLabels,
    facilityLabels,
    floodLabels,
  ]);

  const modeHint = {
    close_road: "Click any road or bridge on the map to Close / Reopen it",
    emergency: "Click any point on the map to dispatch Ambulance / Fire Route",
    propose_building: "Click anywhere on the map to place a Proposed 3D Building",
    propose_park: "Click anywhere on the map to place a Proposed Green Park",
    propose_road: pendingRoadStart
      ? "Click the END point of your Proposed Road / Bridge"
      : "Click the START point of your Proposed Road / Bridge",
  }[mapMode];

  return (
    <div className={`relative h-full w-full overflow-hidden ${mapMode !== "explore" ? "cursor-crosshair" : ""}`}>
      <div ref={containerRef} className="h-full w-full" />

      <div className="pointer-events-auto absolute left-3 top-3 z-20 rounded-xl border border-slate-700/80 bg-slate-950/90 px-3 py-2 text-[11px] text-slate-200 shadow-lg backdrop-blur">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-rose-400" /> Hospital</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> School</span>
          <span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm bg-yellow-300" /> Roads</span>
        </div>
        {layers.flood && floodResult && (
          <div className="mt-1.5 flex flex-wrap items-center gap-3 border-t border-slate-800 pt-1.5">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-cyan-400" /> Shallow</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-blue-600" /> Deep</span>
            <span className="flex items-center gap-1.5 font-semibold text-rose-300"><span className="h-2.5 w-2.5 rounded-sm bg-rose-600" /> CRITICAL</span>
          </div>
        )}
      </div>

      <div className="absolute right-3 top-3 z-20 flex items-center gap-1.5">
        <div className="flex rounded-lg border border-slate-700 bg-slate-950/90 p-0.5 text-[11px] backdrop-blur">
          {[{ id: "dark", label: "Dark Twin" }, { id: "clean", label: "Clean" }, { id: "street", label: "Street" }].map((t) => (
            <button
              key={t.id}
              onClick={() => handleThemeChange(t.id)}
              className={`rounded-md px-2 py-1 font-medium transition ${
                mapTheme === t.id ? "bg-sky-500 text-slate-950" : "text-slate-300 hover:text-white"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button
          onClick={() => setShowLabels((v) => !v)}
          className={`rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold shadow-lg backdrop-blur ${
            showLabels ? "bg-amber-400 text-slate-950" : "bg-slate-950/90 text-slate-300"
          }`}
        >
          Labels
        </button>
        <button
          onClick={toggleCamera3D}
          className="rounded-lg border border-slate-700 bg-slate-950/90 px-2.5 py-1.5 text-[11px] font-semibold text-sky-300 shadow-lg backdrop-blur hover:bg-slate-800"
        >
          {is3D ? "3D ON" : "2D"}
        </button>
      </div>

      {modeHint && (
        <div className="pointer-events-none absolute left-3 top-20 z-20 rounded-full border border-sky-400/50 bg-slate-950/90 px-3.5 py-1 text-[11px] font-medium text-sky-300 shadow-lg backdrop-blur">
          {modeHint}
        </div>
      )}

      {hoverInfo && (
        <div
          className="pointer-events-none absolute z-30 rounded-lg border border-slate-700 bg-slate-900/95 px-3 py-2 text-xs shadow-xl backdrop-blur"
          style={{ left: hoverInfo.x + 12, top: hoverInfo.y + 12 }}
        >
          <div className="font-semibold text-white">{hoverInfo.title}</div>
          <div className="text-slate-300">{hoverInfo.subtitle}</div>
        </div>
      )}

      <div className="pointer-events-auto absolute bottom-2 left-2 z-20 rounded bg-slate-950/80 px-2.5 py-1 text-[11px] text-slate-300 backdrop-blur">
        © OpenStreetMap contributors · OpenFreeMap · AWS Terrain · Copernicus/Open-Meteo · Planetary Computer
      </div>
    </div>
  );
}