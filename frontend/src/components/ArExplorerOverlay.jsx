import React, { useEffect, useRef, useState } from "react";
import { Camera, RotateCw, Sparkles, VideoOff, X } from "lucide-react";
import { Deck } from "@deck.gl/core";
import { GeoJsonLayer, ScatterplotLayer } from "@deck.gl/layers";

function makeBoxFc(items, halfDeg, getProps) {
  return {
    type: "FeatureCollection",
    features: items.map((item) => {
      const { lon, lat } = item;
      return {
        type: "Feature",
        properties: getProps(item),
        geometry: {
          type: "Polygon",
          coordinates: [[
            [lon - halfDeg, lat - halfDeg],
            [lon + halfDeg, lat - halfDeg],
            [lon + halfDeg, lat + halfDeg],
            [lon - halfDeg, lat + halfDeg],
            [lon - halfDeg, lat - halfDeg],
          ]],
        },
      };
    }),
  };
}

export default function ArExplorerOverlay({
  cityData,
  proposedBuildings,
  proposedParks,
  proposedRoads,
  floodResult,
  evacResult,
  onClose,
}) {
  const videoRef = useRef(null);
  const deckHostRef = useRef(null);
  const deckRef = useRef(null);

  const city = cityData?.city;
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraNote, setCameraNote] = useState("Starting AR camera...");
  const [autoSpin, setAutoSpin] = useState(true);
  const [showFloodAr, setShowFloodAr] = useState(true);
  const [viewState, setViewState] = useState({
    longitude: city?.lon || 0,
    latitude: city?.lat || 0,
    zoom: 14.1,
    pitch: 62,
    bearing: -20,
  });

  // Start live webcam / phone rear camera for AR backdrop
  useEffect(() => {
    let activeStream = null;
    async function startCam() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraNote("Virtual AR Hologram Mode (camera API unavailable)");
        return;
      }
      try {
        activeStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
        if (videoRef.current) {
          videoRef.current.srcObject = activeStream;
          setCameraActive(true);
          setCameraNote("Live AR Camera Active — Drag or pinch to rotate 3D city hologram");
        }
      } catch {
        setCameraActive(false);
        setCameraNote("Virtual Tabletop AR Mode (allow camera permission for live desk AR)");
      }
    }
    startCam();
    return () => {
      if (activeStream) {
        activeStream.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  // Auto-rotate 3D hologram gently
  useEffect(() => {
    if (!autoSpin) return;
    const id = setInterval(() => {
      setViewState((vs) => ({ ...vs, bearing: (vs.bearing + 0.45) % 360 }));
    }, 45);
    return () => clearInterval(id);
  }, [autoSpin]);

  // Initialize transparent deck.gl WebGL Hologram
  useEffect(() => {
    if (!deckHostRef.current || !city) return;
    const deck = new Deck({
      parent: deckHostRef.current,
      viewState,
      onViewStateChange: ({ viewState: next }) => setViewState(next),
      controller: true,
      style: { position: "absolute", inset: "0", background: "transparent" },
      layers: [],
    });
    deckRef.current = deck;
    return () => {
      deck.finalize();
      deckRef.current = null;
    };
  }, [city?.city_id]);

  // Update Hologram Layers & Camera
  useEffect(() => {
    if (!deckRef.current || !cityData) return;

    const layers = [];

    if (cityData.study_circle) {
      layers.push(
        new GeoJsonLayer({
          id: "ar-base-ring",
          data: cityData.study_circle,
          stroked: true,
          filled: true,
          getFillColor: [15, 23, 42, 75],
          getLineColor: [56, 189, 248, 220],
          getLineWidth: 22,
          lineWidthMinPixels: 2,
        })
      );
    }

    if (cityData.roads) {
      layers.push(
        new GeoJsonLayer({
          id: "ar-roads",
          data: cityData.roads,
          stroked: true,
          filled: false,
          getLineColor: [56, 189, 248, 130],
          getLineWidth: 8,
          lineWidthMinPixels: 1,
        })
      );
    }

    if (cityData.buildings) {
      layers.push(
        new GeoJsonLayer({
          id: "ar-buildings",
          data: cityData.buildings,
          extruded: true,
          getElevation: (f) => (f.properties.height || 9) * 1.4,
          getFillColor: [148, 163, 184, 175],
          getLineColor: [56, 189, 248, 110],
        })
      );
    }

    if (showFloodAr && floodResult?.flood_geojson?.features?.length) {
      layers.push(
        new GeoJsonLayer({
          id: "ar-flood",
          data: floodResult.flood_geojson,
          extruded: true,
          filled: true,
          stroked: false,
          getElevation: (f) => Math.max(2, (f.properties.depth_m || 0.2) * 3.0),
          getFillColor: (f) =>
            (f.properties.depth_m || 0) >= 0.85 ? [244, 63, 94, 180] : [14, 165, 233, 140],
        })
      );
    }

    if (evacResult?.evacuation_routes_geojson?.features?.length) {
      layers.push(
        new GeoJsonLayer({
          id: "ar-evac",
          data: evacResult.evacuation_routes_geojson,
          stroked: true,
          filled: false,
          getLineColor: [16, 185, 129, 255],
          getLineWidth: 26,
          lineWidthMinPixels: 4,
        })
      );
    }

    // Proposed Buildings (Bright Glowing Gold-Cyan 3D Towers)
    if (proposedBuildings.length) {
      layers.push(
        new GeoJsonLayer({
          id: "ar-proposed-buildings",
          data: makeBoxFc(proposedBuildings, 0.00028, (b) => ({ height: b.height })),
          extruded: true,
          filled: true,
          stroked: true,
          getElevation: (f) => (f.properties.height || 30) * 1.8,
          getFillColor: [34, 211, 238, 245],
          getLineColor: [255, 255, 255, 240],
        })
      );
    }

    // Proposed Parks (Glowing Emerald 3D Green Zones)
    if (proposedParks.length) {
      layers.push(
        new ScatterplotLayer({
          id: "ar-proposed-parks",
          data: proposedParks,
          filled: true,
          stroked: true,
          getPosition: (p) => [p.lon, p.lat, 8],
          getRadius: 150,
          getFillColor: [16, 185, 129, 210],
          getLineColor: [167, 243, 208, 255],
          lineWidthMinPixels: 2,
        })
      );
    }

    // Proposed Roads / Bridges (Glowing Gold Corridors)
    if (proposedRoads.length) {
      layers.push(
        new GeoJsonLayer({
          id: "ar-proposed-roads",
          data: {
            type: "FeatureCollection",
            features: proposedRoads.map((r) => ({
              type: "Feature",
              properties: {},
              geometry: {
                type: "LineString",
                coordinates: [
                  [r.from_lon, r.from_lat],
                  [r.to_lon, r.to_lat],
                ],
              },
            })),
          },
          stroked: true,
          filled: false,
          getLineColor: [250, 204, 21, 255],
          getLineWidth: 28,
          lineWidthMinPixels: 5,
        })
      );
    }

    deckRef.current.setProps({ viewState, layers });
  }, [
    cityData,
    viewState,
    proposedBuildings,
    proposedParks,
    proposedRoads,
    floodResult,
    evacResult,
    showFloodAr,
  ]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950">
      {/* Camera Video Backdrop (or Hologram Grid Fallback) */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`absolute inset-0 h-full w-full object-cover ${
          cameraActive ? "opacity-90" : "opacity-0"
        }`}
      />
      {!cameraActive && (
        <div
          className="absolute inset-0 bg-[radial-gradient(circle_at_center,_rgba(14,165,233,0.18)_0%,_rgba(2,6,23,0.98)_70%)]"
          style={{
            backgroundImage:
              "linear-gradient(rgba(56,189,248,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(56,189,248,0.08) 1px, transparent 1px)",
            backgroundSize: "40px 40px",
          }}
        />
      )}

      {/* Transparent 3D Deck.gl Hologram Canvas */}
      <div ref={deckHostRef} className="absolute inset-0" />

      {/* Top AR HUD */}
      <div className="relative z-10 flex items-center justify-between border-b border-sky-500/30 bg-slate-950/75 px-5 py-3 backdrop-blur">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/20 px-3 py-1 text-xs font-bold text-sky-300 ring-1 ring-sky-400/40">
            {cameraActive ? <Camera className="h-3.5 w-3.5" /> : <VideoOff className="h-3.5 w-3.5" />}
            AR City Explorer — {city?.name}
          </span>
          <span className="hidden text-xs text-slate-300 sm:inline">{cameraNote}</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setAutoSpin((s) => !s)}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
              autoSpin ? "bg-sky-500 text-slate-950" : "bg-slate-800 text-slate-200"
            }`}
          >
            <RotateCw className="h-3.5 w-3.5" /> {autoSpin ? "Spinning" : "Spin"}
          </button>
          {floodResult && (
            <button
              onClick={() => setShowFloodAr((f) => !f)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                showFloodAr ? "bg-rose-500 text-white" : "bg-slate-800 text-slate-200"
              }`}
            >
              Flood Overlay
            </button>
          )}
          <button
            onClick={onClose}
            className="flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
          >
            <X className="h-4 w-4" /> Exit AR
          </button>
        </div>
      </div>

      {/* Bottom AR Proposal Summary Pill */}
      <div className="pointer-events-none relative z-10 mt-auto flex justify-center pb-6">
        <div className="flex flex-wrap items-center gap-4 rounded-full border border-sky-400/40 bg-slate-950/85 px-5 py-2 text-xs text-slate-200 shadow-2xl backdrop-blur">
          <span className="flex items-center gap-1.5 text-cyan-300">
            <Sparkles className="h-3.5 w-3.5" /> Proposed Buildings: <b>{proposedBuildings.length}</b>
          </span>
          <span className="text-emerald-300">
            Proposed Parks: <b>{proposedParks.length}</b>
          </span>
          <span className="text-amber-300">
            Proposed Roads/Bridges: <b>{proposedRoads.length}</b>
          </span>
          <span className="text-slate-400">Drag to rotate · Scroll to zoom</span>
        </div>
      </div>
    </div>
  );
}