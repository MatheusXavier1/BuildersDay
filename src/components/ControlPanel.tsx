import Link from "next/link";
import type { ReactNode } from "react";

interface ControlPanelProps {
  time: string; // HH:MM no Rio
  isPlaying: boolean;
  onPlayPause: () => void;
  onAddMinutes: (minutes: number) => void;
  agenda: ReactNode;
  rotina: ReactNode;
  testes: ReactNode;
}

function Cartao({ titulo, children }: { titulo?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      {titulo && <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">{titulo}</h2>}
      {children}
    </section>
  );
}

/** Painel de controle da demo, fora do celular. */
export default function ControlPanel({
  time, isPlaying, onPlayPause, onAddMinutes, agenda, rotina, testes,
}: ControlPanelProps) {
  const botao = "rounded-lg px-3 py-2 text-sm font-semibold transition";
  return (
    <aside aria-label="Painel de controle" className="space-y-4">
      <header className="flex items-center gap-3">
        <div aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#075E54] text-2xl">
          🚌
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Bora Lá</h1>
          <p className="text-sm text-slate-600">Seu copiloto de mobilidade no Rio</p>
        </div>
        {/* abre em outra aba para não apagar a conversa, que vive só em memória */}
        <Link href="/operador" target="_blank" className="text-right text-xs text-slate-500 underline hover:text-slate-800">
          Painel SMTR · Nível 3
        </Link>
      </header>

      <Cartao titulo="Tempo simulado">
        <div className="flex items-center gap-3">
          <span className="mr-auto font-mono text-4xl font-bold tabular-nums text-[#075E54]">{time}</span>
          <button onClick={onPlayPause} className={`${botao} bg-[#075E54] text-white hover:bg-[#0A7264]`}>
            {isPlaying ? "⏸ Pause" : "▶ Play"}
          </button>
          <button onClick={() => onAddMinutes(5)} title="Avançar 5 minutos"
            className={`${botao} bg-emerald-100 text-emerald-900 hover:bg-emerald-200`}>
            +5 min
          </button>
        </div>
        <p className="mt-1 text-xs text-slate-500">Hora do Rio. O +5 min também checa se há aviso para enviar.</p>
      </Cartao>

      <Cartao titulo="Agenda">{agenda}</Cartao>
      <Cartao>{rotina}</Cartao>
      <Cartao titulo="Testes rápidos">{testes}</Cartao>
    </aside>
  );
}
