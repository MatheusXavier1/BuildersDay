"use client";

import { formatTimeRio } from "@/lib/client-utils";

interface ChatHeaderProps {
  currentTime: string;
  isPlaying: boolean;
  onPlayPause: () => void;
  onAddMinutes: (minutes: number) => void;
  onAgendaClick: () => void;
  onRoutineClick: () => void;
  routineCount: number;
}

export default function ChatHeader({
  currentTime,
  isPlaying,
  onPlayPause,
  onAddMinutes,
  onAgendaClick,
  onRoutineClick,
  routineCount,
}: ChatHeaderProps) {
  const timeRio = formatTimeRio(currentTime);

  return (
    <header className="bg-gradient-to-r from-emerald-700 to-emerald-600 text-white px-4 py-4 shadow-md">
      <div className="max-w-2xl mx-auto space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-700 font-bold">
              🚌
            </div>
            <div>
              <h1 className="text-lg font-bold">RioBus IA · Monitor de Mobilidade</h1>
              <p className="text-xs text-emerald-100">● Online</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 bg-emerald-800/40 p-3 rounded-lg">
          <span className="text-sm font-mono font-bold">{timeRio}</span>

          <div className="flex gap-2">
            <button
              onClick={onPlayPause}
              className="px-3 py-1.5 bg-emerald-100 text-emerald-700 hover:bg-white transition text-sm font-medium rounded"
              title={isPlaying ? "Pausar" : "Reproduzir"}
            >
              {isPlaying ? "⏸ Pausa" : "▶ Play"}
            </button>
            <button
              onClick={() => onAddMinutes(5)}
              className="px-3 py-1.5 bg-emerald-100 text-emerald-700 hover:bg-white transition text-sm font-medium rounded"
              title="Avançar 5 minutos"
            >
              +5 min
            </button>
          </div>

          <div className="flex gap-2 ml-auto">
            <button
              onClick={onAgendaClick}
              className="px-3 py-1.5 bg-white/20 hover:bg-white/30 transition text-sm font-medium rounded"
              title="Agenda"
            >
              📅 Agenda
            </button>
            <button
              onClick={onRoutineClick}
              className="px-3 py-1.5 bg-white/20 hover:bg-white/30 transition text-sm font-medium rounded"
              title="Rotina"
            >
              📋 Rotina ({routineCount})
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
