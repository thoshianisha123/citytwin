import React, { useState } from "react";
import { Bot, Loader2, MessageSquare, Send, Sparkles, X } from "lucide-react";
import { askAiAssistant } from "../api/client";

const QUICK_PROMPTS = [
  "What happens if the main bridge is closed during 90 mm/hr rain?",
  "Find fastest ambulance route avoiding flooded roads",
  "Check live air quality and traffic delay",
];

export default function AiChatWidget({ cityId, cityName, onApplyResults }) {
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState("en");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState([
    {
      role: "assistant",
      text: `Hi! Ask me any "what-if" question for ${cityName} in English, Telugu, or Hindi.`,
      tools: [],
    },
  ]);

  async function sendMessage(text) {
    const q = (text || input).trim();
    if (!q || loading) return;
    setInput("");
    setMessages((prev) => [...prev, { role: "user", text: q }]);
    setLoading(true);
    try {
      const res = await askAiAssistant(cityId, q, language);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: res.reply, tools: res.tools_used || [] },
      ]);
      if (res.results) {
        onApplyResults?.(res.results);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: `Error: ${err.message}`, tools: [] },
      ]);
    } finally {
      setLoading(false);
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="absolute bottom-14 right-4 z-30 flex items-center gap-2 rounded-full bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-2xl transition hover:bg-sky-400"
      >
        <MessageSquare className="h-4 w-4" />
        Ask CityTwin AI
      </button>
    );
  }

  return (
    <div className="absolute bottom-14 right-4 z-30 flex h-[430px] w-[360px] flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900/95 shadow-2xl backdrop-blur">
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/70 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-sky-400" />
          <span className="text-xs font-bold text-white">CityTwin AI (Claude)</span>
        </div>
        <div className="flex items-center gap-1">
          {[
            { code: "en", label: "EN" },
            { code: "te", label: "తెలుగు" },
            { code: "hi", label: "हिन्दी" },
          ].map((l) => (
            <button
              key={l.code}
              onClick={() => setLanguage(l.code)}
              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                language === l.code
                  ? "bg-sky-500 text-slate-950"
                  : "bg-slate-800 text-slate-300"
              }`}
            >
              {l.label}
            </button>
          ))}
          <button
            onClick={() => setOpen(false)}
            className="ml-1 rounded p-1 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-3 text-xs">
        {messages.map((m, i) => (
          <div
            key={i}
            className={`rounded-xl px-3 py-2 ${
              m.role === "user"
                ? "ml-8 bg-sky-500/20 text-sky-100 ring-1 ring-sky-500/30"
                : "mr-4 bg-slate-800/90 text-slate-200"
            }`}
          >
            <div className="whitespace-pre-wrap leading-relaxed">{m.text}</div>
            {m.tools?.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {m.tools.map((t, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300"
                  >
                    <Sparkles className="h-2.5 w-2.5" /> {t}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
        {loading && (
          <div className="flex items-center gap-2 text-slate-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
            Running urban simulations...
          </div>
        )}
      </div>

      {/* Quick prompts */}
      <div className="flex gap-1.5 overflow-x-auto border-t border-slate-800/80 px-2.5 py-1.5">
        {QUICK_PROMPTS.map((qp, idx) => (
          <button
            key={idx}
            onClick={() => sendMessage(qp)}
            className="shrink-0 rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-[10px] text-slate-300 hover:border-sky-500"
          >
            {qp.slice(0, 34)}...
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="flex items-center gap-2 border-t border-slate-800 bg-slate-950/70 p-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask what-if question..."
          className="flex-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs text-white outline-none ring-1 ring-slate-700 focus:ring-sky-500"
        />
        <button
          type="submit"
          disabled={loading}
          className="rounded-lg bg-sky-500 p-1.5 text-slate-950 hover:bg-sky-400 disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
}