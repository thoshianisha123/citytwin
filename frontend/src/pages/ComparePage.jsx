import React, { useEffect, useState } from "react";
import { ArrowLeft, GitCompare } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fetchSimulations } from "../api/client";

export default function ComparePage({ cityId, cityName, onBack }) {
  const [sims, setSims] = useState([]);
  const [simAId, setSimAId] = useState("");
  const [simBId, setSimBId] = useState("");

  useEffect(() => {
    fetchSimulations(cityId).then((res) => {
      const list = res.simulations || [];
      setSims(list);
      if (list[0]) setSimAId(list[0].sim_id);
      if (list[1]) setSimBId(list[1].sim_id);
    });
  }, [cityId]);

  const simA = sims.find((s) => s.sim_id === simAId);
  const simB = sims.find((s) => s.sim_id === simBId);

  const metricKeys = Array.from(
    new Set([
      ...Object.keys(simA?.metrics || {}),
      ...Object.keys(simB?.metrics || {}),
    ])
  ).filter((k) => typeof (simA?.metrics?.[k] ?? simB?.metrics?.[k]) === "number");

  const chartData = metricKeys.slice(0, 5).map((k) => ({
    metric: k.replace(/_/g, " ").slice(0, 14),
    A: Number(simA?.metrics?.[k] ?? 0),
    B: Number(simB?.metrics?.[k] ?? 0),
  }));

  return (
    <div className="min-h-screen bg-slate-950 p-6 text-slate-100">
      <div className="mx-auto max-w-5xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <button onClick={onBack} className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs hover:bg-slate-800">
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Twin
            </button>
            <h1 className="flex items-center gap-2 text-lg font-bold">
              <GitCompare className="h-5 w-5 text-sky-400" />
              Scenario Compare — {cityName}
            </h1>
          </div>
        </div>

        {sims.length < 2 ? (
          <div className="mt-10 rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
            Run at least 2 Flood or Traffic simulations on the Dashboard first, then compare them side by side here!
          </div>
        ) : (
          <div className="mt-6 space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                <label className="text-xs font-semibold text-sky-400">Scenario A</label>
                <select
                  value={simAId}
                  onChange={(e) => setSimAId(e.target.value)}
                  className="mt-2 w-full rounded-lg bg-slate-950 px-3 py-2 text-sm ring-1 ring-slate-700"
                >
                  {sims.map((s) => (
                    <option key={s.sim_id} value={s.sim_id}>{s.label} ({s.sim_id})</option>
                  ))}
                </select>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                <label className="text-xs font-semibold text-emerald-400">Scenario B</label>
                <select
                  value={simBId}
                  onChange={(e) => setSimBId(e.target.value)}
                  className="mt-2 w-full rounded-lg bg-slate-950 px-3 py-2 text-sm ring-1 ring-slate-700"
                >
                  {sims.map((s) => (
                    <option key={s.sim_id} value={s.sim_id}>{s.label} ({s.sim_id})</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="h-72 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="metric" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155" }} />
                  <Legend />
                  <Bar dataKey="A" name="Scenario A" fill="#38bdf8" />
                  <Bar dataKey="B" name="Scenario B" fill="#10b981" />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950 text-slate-400">
                  <tr>
                    <th className="p-3">Metric</th>
                    <th className="p-3 text-sky-400">Scenario A</th>
                    <th className="p-3 text-emerald-400">Scenario B</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {metricKeys.map((k) => (
                    <tr key={k}>
                      <td className="p-3 capitalize text-slate-300">{k.replace(/_/g, " ")}</td>
                      <td className="p-3 font-semibold">{simA?.metrics?.[k] ?? "—"}</td>
                      <td className="p-3 font-semibold">{simB?.metrics?.[k] ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}