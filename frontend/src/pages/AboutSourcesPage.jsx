import React from "react";
import { ArrowLeft, Database } from "lucide-react";

const SOURCES = [
  { name: "OpenStreetMap & Nominatim / Overpass", role: "City boundaries, roads, bridges, buildings, hospitals, schools, water bodies", license: "ODbL (© OpenStreetMap contributors)" },
  { name: "Copernicus DEM (via Open-Meteo & AWS Terrarium)", role: "Global 30m/90m terrain elevation for 3D relief and flood runoff modeling", license: "Copernicus Open Licence" },
  { name: "Open-Meteo Weather & Air Quality API", role: "Live rainfall, temperature, wind, PM2.5, PM10, NO2, and US AQI", license: "CC BY 4.0 (No paid key)" },
  { name: "Microsoft Planetary Computer STAC", role: "Sentinel-2 L2A & Landsat thermal scene discovery for NDVI / Heat Island", license: "Open Data / CC BY 4.0" },
  { name: "WorldPop / GHSL Methodology", role: "Spatial population density & 2030/2040 urban growth projections", license: "CC BY 4.0" },
  { name: "OpenFreeMap & MapLibre GL / deck.gl", role: "Token-free vector base map tiles and GPU-accelerated 3D rendering", license: "Open Source / BSD" },
];

export default function AboutSourcesPage({ onBack }) {
  return (
    <div className="min-h-screen bg-slate-950 p-6 text-slate-100">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
          <button onClick={onBack} className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs hover:bg-slate-800">
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>
          <h1 className="flex items-center gap-2 text-lg font-bold">
            <Database className="h-5 w-5 text-sky-400" />
            Open Data Sources &amp; Limitations
          </h1>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {SOURCES.map((s) => (
            <div key={s.name} className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="text-sm font-semibold text-white">{s.name}</div>
              <p className="mt-1 text-xs text-slate-300">{s.role}</p>
              <div className="mt-2 text-[11px] text-sky-400">{s.license}</div>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <div className="font-bold">Known Limitations</div>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            <li>Building footprints &amp; facility completeness depend on local OpenStreetMap contributor coverage.</li>
            <li>Flood depths use DEM elevation + local runoff accumulation rather than full 2D Saint-Venant hydrodynamics.</li>
            <li>Traffic delays use BPR equilibrium estimates on the OSM road graph rather than live vehicle GPS feeds.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}