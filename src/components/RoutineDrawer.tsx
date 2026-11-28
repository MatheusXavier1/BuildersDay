"use client";

import { Routine } from "@/types/mobility";

interface RoutineDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  routine: Routine;
  onRemoveItem: (id: string) => void;
}

const SOURCE_LABELS: Record<string, string> = {
  google_calendar: "📅 Google Agenda",
  fixed_chat: "🔁 Rotina Fixa",
  adhoc_chat: "✏️ Avulso",
};

function SourceBadge({ source }: { source: string }) {
  const label = SOURCE_LABELS[source] || source;
  const colors: Record<string, string> = {
    google_calendar: "bg-blue-100 text-blue-800",
    fixed_chat: "bg-purple-100 text-purple-800",
    adhoc_chat: "bg-orange-100 text-orange-800",
  };
  const colorClass = colors[source] || "bg-gray-100 text-gray-800";

  return <span className={`inline-block px-2.5 py-1 ${colorClass} text-xs font-medium rounded-full`}>{label}</span>;
}

export default function RoutineDrawer({ isOpen, onClose, routine, onRemoveItem }: RoutineDrawerProps) {
  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 bg-black/50 z-40" onClick={onClose}></div>

      <div className="fixed right-0 top-0 bottom-0 w-80 bg-white shadow-xl z-50 overflow-y-auto">
        <div className="sticky top-0 bg-white border-b border-gray-200 p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-gray-900">📋 Sua Rotina</h2>
            <button onClick={onClose} className="text-gray-500 hover:text-gray-900 text-xl">
              ✕
            </button>
          </div>
        </div>

        <div className="p-4 space-y-3">
          {routine.length === 0 ? (
            <p className="text-sm text-gray-500 text-center py-8">Nenhum compromisso adicionado ainda</p>
          ) : (
            routine.map((item) => (
              <div key={item.id} className="border border-gray-200 rounded-lg p-3 space-y-2 hover:bg-gray-50 transition">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1">
                    <p className="font-semibold text-gray-900">{item.title}</p>
                    <p className="text-xs text-gray-600">
                      {item.targetTime}
                      {item.date && ` • ${item.date}`}
                      {item.daysOfWeek.length > 0 && ` • ${item.daysOfWeek.length}x/sem`}
                    </p>
                  </div>
                  <button
                    onClick={() => onRemoveItem(item.id)}
                    className="flex-shrink-0 px-2 py-1 text-xs text-red-600 hover:bg-red-50 rounded"
                  >
                    🗑️
                  </button>
                </div>

                <div>
                  <SourceBadge source={item.source} />
                </div>

                {item.originLabel && (
                  <p className="text-xs text-gray-700">
                    <span className="font-medium">Saída:</span> {item.originLabel}
                  </p>
                )}

                {item.destinationLabel && (
                  <p className="text-xs text-gray-700">
                    <span className="font-medium">Destino:</span> {item.destinationLabel}
                  </p>
                )}

                {item.preferredLines.length > 0 && (
                  <p className="text-xs text-gray-700">
                    <span className="font-medium">Linhas:</span> {item.preferredLines.join(", ")}
                  </p>
                )}

                {item.bufferMinutes > 0 && (
                  <p className="text-xs text-gray-700">
                    <span className="font-medium">Folga:</span> {item.bufferMinutes} min
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </>
  );
}
