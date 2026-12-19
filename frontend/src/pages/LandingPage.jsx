import React, { useEffect, useState } from "react";
import { Building2, CloudRain, Compass, MessageSquare, Search, Sparkles, History } from "lucide-react";
import { fetchCachedCities } from "../api/client";

const DEMO_PRESETS = ["Pune", "Vijayawada", "Hyderabad", "Kakinada", "Nairobi"];

export default function LandingPage({ onGenerate, onOpenCached }) {
  const [cityName, setCityName] = useState("");
  const [radiusKm, setRadiusKm] = useState(5);
  const [cachedCities, setCachedCities] = useState([]);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetchCachedCities().then(setCachedCities).catch(() => {});
  }, []);

  async function handleSubmit(e, presetName = null) {
    e?.preventDefault();
    const target = (presetName || cityName).trim();
    if (!target) return;
    setError("");
    setSubmitting(true);
    try {
      await onGenerate(target, radiusKm);
    } catch (err) {
      setError(err.message);
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-slate-100">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/20 text-sky-400 ring-1 ring-sky-400/40">
            <Building2 className="h-5 w-5" />
          </div>
          <span className="text-xl font-bold tracking-tight">CityTwin</span>
        </div>
        <span className="rounded-full border border-slate-800 bg-slate-900/70 px-3 py-1 text-xs text-slate-400">
          100% Open Data · Zero Hardware · Any City
        </span>
      </header>

      <main className="mx-auto max-w-5xl px-6 pb-20 pt-10 text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3.5 py-1 text-xs font-medium text-sky-300">
          <Sparkles className="h-3.5 w-3.5" />
          Digital Twin for any city in 30 seconds
        </div>

        <h1 className="mt-5 text-4xl font-extrabold tracking-tight sm:text-6xl">
          Simulate floods, traffic &amp; emergencies for{" "}
          <span className="bg-gradient-to-r from-sky-400 to-emerald-400 bg-clip-text text-transparent">
            any city on Earth
          </span>
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-base text-slate-400 sm:text-lg">
          Enter any city name. CityTwin automatically fetches open terrain, roads, 3D buildings,
          hospitals, and water bodies to spin up an interactive urban digital twin.
        </p>

        <form
          onSubmit={handleSubmit}
          className="mx-auto mt-8 flex max-w-2xl flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-3 shadow-2xl sm:flex-row sm:items-center"
        >
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-3.5 h-5 w-5 text-slate-400" />
            <input
              type="text"
              value={cityName}
              onChange={(e) => setCityName(e.target.value)}
              placeholder="Enter any city (e.g. Pune, Kakinada, Nairobi)..."
              className="w-full rounded-xl bg-slate-950/70 py-3 pl-11 pr-4 text-sm text-white placeholder-slate-500 outline-none ring-1 ring-slate-800 focus:ring-sky-500"
            />
          </div>

          <div className="flex items-center gap-2 px-2 text-xs text-slate-300">
            <span>Radius:</span>
            <select
              value={radiusKm}
              onChange={(e) => setRadiusKm(Number(e.target.value))}
              className="rounded-lg bg-slate-950 px-2.5 py-2 text-xs ring-1 ring-slate-800"
            >
              <option value={3}>3 km</option>
              <option value={5}>5 km</option>
              <option value={8}>8 km</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="rounded-xl bg-sky-500 px-6 py-3 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
          >
            {submitting ? "Starting..." : "Build 3D Twin"}
          </button>
        </form>

        {error && (
          <p className="mx-auto mt-3 max-w-xl rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-sm text-red-300">
            {error}
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-400">
          <span>Try:</span>
          {DEMO_PRESETS.map((city) => (
            <button
              key={city}
              onClick={() => handleSubmit(null, city)}
              className="rounded-full border border-slate-800 bg-slate-900 px-3 py-1 text-slate-300 transition hover:border-sky-500/50 hover:text-sky-300"
            >
              {city}
            </button>
          ))}
        </div>

        {cachedCities.length > 0 && (
          <div className="mx-auto mt-10 max-w-3xl rounded-2xl border border-slate-800 bg-slate-900/50 p-4 text-left">
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <History className="h-4 w-4 text-sky-400" />
              Cached Cities (Instant Load)
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {cachedCities.map((c) => (
                <button
                  key={c.city_id}
                  onClick={() => onOpenCached(c.city_id)}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-2.5 text-left transition hover:border-sky-500/50"
                >
                  <div>
                    <div className="text-sm font-medium text-white">{c.name}</div>
                    <div className="text-xs text-slate-400">
                      {c.radius_km} km · {c.stats?.buildings_count ?? 0} buildings
                    </div>
                  </div>
                  <span className="text-xs font-medium text-sky-400">Open →</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <section className="mt-16 grid gap-4 text-left sm:grid-cols-3">
          {[
            {
              icon: Compass,
              title: "1. Enter Any City",
              desc: "Nominatim geocodes the city center and administrative boundary automatically.",
            },
            {
              icon: CloudRain,
              title: "2. Live Open Data Fusion",
              desc: "OSM roads, 3D buildings, facilities, and terrain are fetched and cached in seconds.",
            },
            {
              icon: MessageSquare,
              title: "3. Simulate & Ask AI",
              desc: "Run flood, traffic, and emergency routing scenarios in English, Telugu, or Hindi.",
            },
          ].map((card) => (
            <div
              key={card.title}
              className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5"
            >
              <card.icon className="h-6 w-6 text-sky-400" />
              <h3 className="mt-3 text-base font-semibold text-white">{card.title}</h3>
              <p className="mt-1.5 text-sm text-slate-400">{card.desc}</p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}