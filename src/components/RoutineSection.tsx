"use client";

import type { Routine, RoutineSource } from "@/types/mobility";

const ORIGENS: Record<RoutineSource, { rotulo: string; cor: string }> = {
  google_calendar: { rotulo: "Google Agenda", cor: "bg-blue-100 text-blue-800" },
  fixed_chat: { rotulo: "Rotina Fixa", cor: "bg-purple-100 text-purple-800" },
  adhoc_chat: { rotulo: "Avulso", cor: "bg-orange-100 text-orange-800" },
};

const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

function quando(date: string | null, dias: number[]) {
  if (date) return date.split("-").reverse().join("/");
  return dias.length === 7 ? "todo dia" : dias.map((d) => DIAS[d]).join(", ");
}

/** Rotina consolidada das três fontes, expansível. */
export default function RoutineSection({ routine, onRemoveItem }: { routine: Routine; onRemoveItem: (id: string) => void }) {
  return (
    <details open className="group">
      <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-bold uppercase tracking-wide text-slate-500">
        <span>Rotina consolidada ({routine.length})</span>
        <span aria-hidden className="transition group-open:rotate-180">▾</span>
      </summary>
      {routine.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">Nenhum compromisso adicionado ainda.</p>
      ) : (
        <ul className="mt-2 max-h-72 space-y-2 overflow-y-auto pr-1">
          {[...routine]
            .sort((a, b) => a.targetTime.localeCompare(b.targetTime))
            .map((item) => (
              <li key={item.id} className="rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="flex items-start gap-2">
                  <span className="font-mono text-sm font-bold text-slate-900">
                    {item.timeType === "sair" && <span className="mr-1 text-xs font-medium text-slate-500">sair</span>}
                    {item.targetTime}
                  </span>
                  <span className="min-w-0 flex-1 break-words text-sm font-semibold text-slate-900">{item.title}</span>
                  <button
                    onClick={() => onRemoveItem(item.id)}
                    aria-label={`Remover ${item.title}`}
                    title="Remover"
                    className="shrink-0 rounded px-1 text-sm text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    🗑️
                  </button>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                  <span className={`rounded-full px-2 py-0.5 font-medium ${ORIGENS[item.source].cor}`}>
                    {ORIGENS[item.source].rotulo}
                  </span>
                  <span>{quando(item.date, item.daysOfWeek)}</span>
                  {item.preferredLines.length > 0 && <span>linha {item.preferredLines.join(", ")}</span>}
                  <span>folga {item.bufferMinutes} min</span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  {item.originLabel ? `Embarque: ${item.originLabel}` : "Falta o ponto de embarque (diga no chat)"}
                  {item.destinationLabel && ` · Destino: ${item.destinationLabel}`}
                </p>
              </li>
            ))}
        </ul>
      )}
    </details>
  );
}
