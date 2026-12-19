import React from "react";
import { Clock, Users } from "lucide-react";

const YEARS = [
  { year: 2026, label: "Present (2026)" },
  { year: 2030, label: "2030 (+10%)" },
  { year: 2040, label: "2040 (+39%)" },
];

export default function TimeSlider({ year, onChangeYear, popResult, enabled, onToggle }) {
  return (
    <div className="absolute bottom-9 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-full border border-slate-700 bg-slate-950/90 px-4 py-1.5 text-xs shadow-xl backdrop-blur">
      <button
        onClick={onToggle}
        className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium transition ${
          enabled
            ? "bg-violet-500 text-white"
            : "bg-slate-800 text-slate-300 hover:bg-slate-700"
        }`}
      >
        <Users className="h-3.5 w-3.5" />
        3D Pop
      </button>

      <div className="flex items-center gap-1 text-slate-400">
        <Clock className="h-3.5 w-3.5 text-sky-400" />
        {YEARS.map((y) => (
          <button
            key={y.year}
            onClick={() => onChangeYear(y.year)}
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
              year === y.year
                ? "bg-sky-500 text-slate-950"
                : "text-slate-300 hover:bg-slate-800"
            }`}
          >
            {y.label}
          </button>
        ))}
      </div>

      {popResult && (
        <span className="hidden border-l border-slate-700 pl-3 text-[11px] text-violet-300 sm:inline">
          Est. Pop: <b>{popResult.estimated_total_population?.toLocaleString()}</b>
        </span>
      )}
    </div>
  );
}