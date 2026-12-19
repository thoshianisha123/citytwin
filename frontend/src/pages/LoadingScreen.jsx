import React, { useEffect, useState } from "react";
import { CheckCircle2, Loader2, AlertTriangle } from "lucide-react";
import { subscribeCityProgress } from "../api/client";

const STEPS = [
  { key: "geocoded", label: "Geocoding city boundary" },
  { key: "roads", label: "Fetching road network & bridges" },
  { key: "buildings", label: "Building 3D extruded structures" },
  { key: "facilities", label: "Mapping hospitals, schools & water" },
  { key: "ready", label: "Finalizing 3D scene" },
];

export default function LoadingScreen({ cityId, cityName, onReady, onBack }) {
  const [status, setStatus] = useState({
    progress: 5,
    stage: "geocoded",
    message: `Initializing twin for ${cityName}...`,
    status: "processing",
  });

  useEffect(() => {
    const unsub = subscribeCityProgress(
      cityId,
      (payload) => {
        setStatus(payload);
        if (payload.status === "ready") {
          setTimeout(() => onReady(cityId), 400);
        }
      },
      (err) => {
        setStatus((prev) => ({
          ...prev,
          status: "failed",
          error_message: err.message,
        }));
      }
    );
    return unsub;
  }, [cityId]);

  const currentIdx = Math.max(
    0,
    STEPS.findIndex((s) => s.key === status.stage)
  );

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-6 text-slate-100">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900/90 p-7 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold text-white">Generating {cityName} Twin</h2>
          <span className="text-sm font-semibold text-sky-400">{status.progress}%</span>
        </div>

        <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-all duration-500"
            style={{ width: `${status.progress}%` }}
          />
        </div>

        <p className="mt-3 text-sm text-slate-300">{status.message}</p>

        <div className="mt-6 space-y-2.5">
          {STEPS.map((step, idx) => {
            const done = status.progress === 100 || idx < currentIdx;
            const active = idx === currentIdx && status.status === "processing";
            return (
              <div key={step.key} className="flex items-center gap-3 text-sm">
                {done ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                ) : active ? (
                  <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
                ) : (
                  <div className="h-4 w-4 rounded-full border border-slate-700" />
                )}
                <span className={done || active ? "text-slate-100" : "text-slate-500"}>
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>

        {status.status === "failed" && (
          <div className="mt-6 rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-300">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4" /> Generation Failed
            </div>
            <p className="mt-1 text-xs">{status.error_message || status.message}</p>
            <button
              onClick={onBack}
              className="mt-3 rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-white hover:bg-slate-700"
            >
              ← Back to Search
            </button>
          </div>
        )}
      </div>
    </div>
  );
}