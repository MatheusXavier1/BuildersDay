"use client";

import { formatTimeRio } from "@/lib/client-utils";
import { VELOCIDADES, type Marco, type useSimulation, type Velocidade } from "@/lib/use-simulation";
import type { ConsolidatedRoutineItem, EventType, Routine } from "@/types/mobility";

const CORES_EVENTO: Record<EventType, string> = {
  atraso: "bg-amber-500",
  comboio: "bg-sky-500",
  buraco: "bg-rose-500",
  desvio: "bg-violet-500",
  viagem_nao_saiu: "bg-slate-500",
};
const NOMES_EVENTO: Record<EventType, string> = {
  atraso: "atraso",
  comboio: "comboio",
  buraco: "buraco de intervalo",
  desvio: "desvio",
  viagem_nao_saiu: "viagem não saiu",
};
const CORES_ROTINA: Record<ConsolidatedRoutineItem["source"], string> = {
  google_calendar: "bg-blue-600",
  fixed_chat: "bg-purple-600",
  adhoc_chat: "bg-orange-500",
};

const LARGURA_BOLINHA_PX = 16; // a mesma do controle, para os marcos alinharem com ela
const posicao = (fracao: number) =>
  `calc(${fracao * 100}% + ${(0.5 - fracao) * LARGURA_BOLINHA_PX}px)`;

/** O compromisso vale no sábado do replay? (a mesma regra do servidor) */
function valeHoje(item: ConsolidatedRoutineItem, data: string) {
  if (item.date === null) return item.daysOfWeek.includes(new Date(`${data}T12:00:00Z`).getUTCDay());
  const hojeReal = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  return item.date === data || (item.source === "google_calendar" && item.date === hojeReal);
}

interface TimeControlProps {
  sim: ReturnType<typeof useSimulation>;
  routine: Routine;
}

export default function TimeControl({ sim, routine }: TimeControlProps) {
  const inicio = Date.parse(sim.janela.inicio);
  const fim = Date.parse(sim.janela.fim);
  const agora = Date.parse(sim.time);
  const totalMin = (fim - inicio) / 60_000;
  const minuto = Math.round((agora - inicio) / 60_000);
  const data = sim.janela.inicio.slice(0, 10);
  const fracao = (ms: number) => Math.min(1, Math.max(0, (ms - inicio) / (fim - inicio)));

  // eventos do mesmo minuto viram um único ponto
  const porMinuto = new Map<string, Marco[]>();
  for (const m of sim.marcos) porMinuto.set(m.t, [...(porMinuto.get(m.t) ?? []), m]);

  const compromissos = routine
    .filter((item) => valeHoje(item, data))
    .map((item) => {
      const ms = Date.parse(`${data}T${item.targetTime}:00Z`) + 3 * 3600 * 1000;
      return { item, ms, fora: ms < inicio ? "antes" : ms > fim ? "depois" : null };
    });

  const botao =
    "rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm font-semibold tabular-nums text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span aria-label="Relógio simulado" className="font-mono text-4xl font-bold leading-none tabular-nums text-[#075E54]">
          {formatTimeRio(sim.time)}
        </span>
        <div className="flex min-w-0 flex-col">
          <span
            className={`w-fit rounded-full px-2 py-0.5 text-xs font-semibold ${
              sim.isPlaying ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"
            }`}
          >
            {sim.isPlaying ? `● Rodando ${sim.speed}x` : "Pausado"}
          </span>
          {/* altura fixa: o aviso aparece sem empurrar o painel */}
          <span role="status" className="h-4 text-xs text-sky-700">
            {sim.checking && <span className="animate-pulse">Verificando alertas...</span>}
          </span>
        </div>
        <div role="group" aria-label="Velocidade do Play" className="ml-auto flex overflow-hidden rounded-lg border border-slate-200 text-xs">
          {(Object.keys(VELOCIDADES).map(Number) as Velocidade[]).map((v) => (
            <button key={v} onClick={() => sim.setSpeed(v)} aria-pressed={sim.speed === v}
              title={`1 minuto simulado a cada ${String(VELOCIDADES[v] / 1000).replace(".", ",")} s`}
              className={`px-2 py-1 font-semibold ${
                sim.speed === v ? "bg-[#075E54] text-white" : "bg-white text-slate-600 hover:bg-slate-100"
              }`}>
              {v}x
            </button>
          ))}
        </div>
      </div>

      <div>
        <div className="relative h-9">
          {/* compromissos da rotina (losangos, acima da barra) */}
          {compromissos.map(({ item, ms, fora }) => (
            <button key={item.id} type="button"
              onClick={() => { sim.scrub(ms - 15 * 60_000); sim.commit(); }}
              title={`${item.targetTime} ${item.title}${fora ? ` (${fora} da janela do replay)` : ""} · clique para ir a 15 min antes`}
              aria-label={`Compromisso ${item.targetTime} ${item.title}${fora ? `, ${fora} da janela` : ""}`}
              style={{ left: posicao(fracao(ms)) }}
              className={`absolute top-0.5 z-10 h-2.5 w-2.5 -translate-x-1/2 rotate-45 ${
                fora ? "border-2 border-slate-500 bg-white" : CORES_ROTINA[item.source]
              }`}
            />
          ))}
          <input
            type="range" min={0} max={totalMin} step={1} value={minuto}
            aria-label="Linha do tempo simulada" aria-valuetext={formatTimeRio(sim.time)}
            onChange={(e) => sim.scrub(inicio + Number(e.target.value) * 60_000)}
            onPointerUp={sim.commit}
            onPointerCancel={sim.commit}
            onKeyUp={sim.commit}
            className="linha-do-tempo absolute inset-x-0 top-2.5 w-full"
            style={{ ["--progresso" as string]: posicao(fracao(agora)) }}
          />
          {/* eventos do Nível 2 (pontos, abaixo da barra) */}
          {[...porMinuto].map(([t, lista]) => (
            <span key={t}
              title={`${formatTimeRio(t)} · ${lista
                .slice(0, 4)
                .map((m) => `${NOMES_EVENTO[m.tipo]} (linha ${m.servico})`)
                .join(", ")}${lista.length > 4 ? ` e mais ${lista.length - 4}` : ""}`}
              style={{ left: posicao(fracao(Date.parse(t))) }}
              className={`absolute bottom-0.5 h-1.5 w-1.5 -translate-x-1/2 rounded-full ${CORES_EVENTO[lista[0].tipo]}`}
            />
          ))}
        </div>
        <div className="flex items-center justify-between text-[11px] tabular-nums text-slate-500">
          <span>{formatTimeRio(sim.janela.inicio)}</span>
          <span>◆ rotina · ● eventos candidatos</span>
          <span>{formatTimeRio(sim.janela.fim)}</span>
        </div>
      </div>

      <div role="group" aria-label="Controles do relógio" className="grid grid-cols-[repeat(3,1fr)_1.7fr_repeat(2,1fr)] gap-1">
        <button className={botao} onClick={sim.reset} title="Voltar ao início e liberar os avisos" aria-label="Reset">↺</button>
        <button className={botao} onClick={() => sim.step(-5)} disabled={agora <= inicio}>-5m</button>
        <button className={botao} onClick={() => sim.step(-1)} disabled={agora <= inicio}>-1m</button>
        <button onClick={sim.togglePlay}
          className="rounded-lg bg-[#075E54] px-2 py-1.5 text-sm font-bold text-white transition hover:bg-[#0A7264]">
          {sim.isPlaying ? "⏸ Pause" : "▶ Play"}
        </button>
        <button className={botao} onClick={() => sim.step(1)} disabled={agora >= fim}>+1m</button>
        <button className={botao} onClick={() => sim.step(5)} disabled={agora >= fim}>+5m</button>
      </div>

      <button onClick={sim.jumpToNextAlert} disabled={sim.jumping}
        className="w-full rounded-lg bg-amber-300 px-3 py-1.5 text-sm font-bold text-slate-900 transition hover:bg-amber-400 disabled:opacity-60">
        {sim.jumping ? "Procurando..." : "⚡ Pular p/ próximo alerta"}
      </button>
      {sim.jumpNote && <p role="status" className="text-xs text-slate-600">{sim.jumpNote}</p>}
    </div>
  );
}
