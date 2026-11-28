"use client";

/**
 * Relógio simulado e verificação de avisos. Regras:
 * - arrastar a linha do tempo só muda o horário; a verificação acontece ao soltar;
 * - cliques em sequência são agrupados (debounce) e uma resposta antiga é descartada;
 * - no Play há no máximo uma verificação em andamento.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import type { UiAlert } from "@/components/MessagesArea";
import type { EventType, NextAlertResponse, ProactiveResponse, Routine, TimelineResponse } from "@/types/mobility";

export const HORA_INICIAL = "2026-01-03T13:15:00Z"; // 10:15 no Rio
/** Janela usada até /api/timeline responder: 00:00–23:59 no Rio (24h completas). */
const JANELA_PADRAO = { inicio: "2026-01-03T03:00:00Z", fim: "2026-01-04T03:00:00Z" };

/** Intervalo real, em ms, para cada minuto simulado. */
export const VELOCIDADES = { 1: 4000, 2: 2000, 5: 800 } as const;
export type Velocidade = keyof typeof VELOCIDADES;

const ESPERA_CLIQUES_MS = 350;
/** Depois de um "não avisar" do modelo ou de um 👎, o mesmo aviso só volta a ser avaliado após isto. */
const PAUSA_DO_AVISO_MIN = 5;

export type Marco = { t: string; tipo: EventType; servico: string; descricao: string };

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

export function useSimulation(routine: Routine, proximaOrdem: () => number) {
  const [time, setTime] = useState(HORA_INICIAL);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<Velocidade>(1);
  const [checking, setChecking] = useState(false);
  const [alert, setAlert] = useState<UiAlert | null>(null);
  const [janela, setJanela] = useState(JANELA_PADRAO);
  const [marcos, setMarcos] = useState<Marco[]>([]);
  const [jumping, setJumping] = useState(false);
  const [jumpNote, setJumpNote] = useState<string | null>(null);

  // refs: o que as chamadas assíncronas precisam ler sempre atualizado
  const timeRef = useRef(time);
  const routineRef = useRef(routine);
  const janelaRef = useRef(janela);
  const alertRef = useRef(alert);
  const avisados = useRef(new Map<string, string>()); // eventKey -> hora simulada do aviso
  const emPausa = useRef(new Map<string, number>()); // eventKey -> só reavaliar a partir deste instante
  const emAndamento = useRef<AbortController | null>(null);
  const agendada = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    routineRef.current = routine;
  }, [routine]);
  useEffect(() => {
    janelaRef.current = janela;
    alertRef.current = alert;
  }, [janela, alert]);

  const linhas = [...new Set(routine.flatMap((r) => r.preferredLines))].sort().join(",");
  useEffect(() => {
    const controle = new AbortController();
    fetch(`/api/timeline?linhas=${encodeURIComponent(linhas)}`, { signal: controle.signal })
      .then((r) => (r.ok ? (r.json() as Promise<TimelineResponse>) : Promise.reject()))
      .then((dados) => {
        setJanela({ inicio: dados.inicio, fim: dados.fim });
        setMarcos(dados.eventos);
      })
      .catch(() => {}); // sem marcos a linha do tempo continua funcionando
    return () => controle.abort();
  }, [linhas]);

  /** Chaves que não devem gerar aviso em `t`. */
  const chavesBloqueadas = (t: string) => [
    ...avisados.current.keys(),
    ...[...emPausa.current].filter(([, ate]) => Date.parse(t) < ate).map(([chave]) => chave),
  ];

  const cancelar = useCallback(() => {
    if (agendada.current) clearTimeout(agendada.current);
    agendada.current = null;
    emAndamento.current?.abort();
    emAndamento.current = null;
    setChecking(false);
  }, []);

  const verificar = useCallback(async (t: string) => {
    if (!routineRef.current.length) return;
    emAndamento.current?.abort();
    const controle = new AbortController();
    emAndamento.current = controle;
    setChecking(true);
    try {
      const res = await fetch("/api/proactive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ simulatedTime: t, routine: routineRef.current, notifiedKeys: chavesBloqueadas(t) }),
        signal: controle.signal,
      });
      if (!res.ok) return;
      const data: ProactiveResponse = await res.json();
      if (controle.signal.aborted || !data.eventKey) return;
      if (!data.shouldNotify) {
        emPausa.current.set(data.eventKey, Date.parse(t) + PAUSA_DO_AVISO_MIN * 60_000);
        return;
      }
      if (avisados.current.has(data.eventKey)) return;
      avisados.current.set(data.eventKey, t);
      setAlert({ ...data, id: `${data.eventKey}@${t}`, at: t, seq: proximaOrdem() });
    } catch (err) {
      if (!controle.signal.aborted) console.error("Proactive check failed:", err);
    } finally {
      if (emAndamento.current === controle) {
        emAndamento.current = null;
        setChecking(false);
      }
    }
  }, [proximaOrdem]);

  /** Muda o relógio (sem verificar). Voltar no tempo desfaz os avisos "do futuro". */
  const irPara = useCallback((ms: number) => {
    const { inicio, fim } = janelaRef.current;
    const novo = iso(Math.min(Date.parse(fim), Math.max(Date.parse(inicio), ms)));
    if (novo < timeRef.current) {
      for (const [chave, quando] of avisados.current) if (quando > novo) avisados.current.delete(chave);
      emPausa.current.clear();
      if (alertRef.current && alertRef.current.at > novo) setAlert(null);
    }
    timeRef.current = novo;
    setTime(novo);
    setJumpNote(null);
    return novo;
  }, []);

  const agendarVerificacao = useCallback((espera = ESPERA_CLIQUES_MS) => {
    if (agendada.current) clearTimeout(agendada.current);
    agendada.current = setTimeout(() => {
      agendada.current = null;
      void verificar(timeRef.current);
    }, espera);
  }, [verificar]);

  /** Arrastando: só a tela muda. */
  const scrub = useCallback((ms: number) => {
    setIsPlaying(false);
    cancelar();
    irPara(ms);
  }, [cancelar, irPara]);

  /** Soltou a linha do tempo. */
  const commit = useCallback(() => agendarVerificacao(60), [agendarVerificacao]);

  const step = useCallback((minutos: number) => {
    cancelar();
    irPara(Date.parse(timeRef.current) + minutos * 60_000);
    agendarVerificacao();
  }, [cancelar, irPara, agendarVerificacao]);

  /** Volta ao início da janela e permite repetir a demonstração (os avisos voltam a disparar). */
  const reset = useCallback(() => {
    setIsPlaying(false);
    cancelar();
    irPara(Date.parse(janelaRef.current.inicio));
    avisados.current.clear();
    emPausa.current.clear();
    setAlert(null);
  }, [cancelar, irPara]);

  const togglePlay = useCallback(() => {
    // no fim da janela, o Play recomeça do início
    if (!isPlaying && timeRef.current >= janelaRef.current.fim) reset();
    setIsPlaying(!isPlaying);
  }, [isPlaying, reset]);

  useEffect(() => {
    if (!isPlaying) return;
    const intervalo = setInterval(() => {
      const novo = irPara(Date.parse(timeRef.current) + 60_000);
      if (!emAndamento.current) void verificar(novo);
      if (novo >= janelaRef.current.fim) setIsPlaying(false);
    }, VELOCIDADES[speed]);
    return () => clearInterval(intervalo);
  }, [isPlaying, speed, irPara, verificar]);

  const jumpToNextAlert = useCallback(async () => {
    setIsPlaying(false);
    cancelar();
    setJumping(true);
    setJumpNote(null);
    try {
      const agora = timeRef.current;
      const res = await fetch("/api/proactive/next", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          simulatedTime: agora, routine: routineRef.current, notifiedKeys: chavesBloqueadas(agora),
        }),
      });
      if (!res.ok) throw new Error();
      const proximo: NextAlertResponse = await res.json();
      if (timeRef.current !== agora) return; // a pessoa mexeu no relógio enquanto esperava
      if (!proximo.simulatedTime) {
        setJumpNote(
          routineRef.current.length
            ? "Nenhum aviso ou compromisso à frente nesta janela. Use ↺ para voltar ao início."
            : "A rotina está vazia: adicione um compromisso (por exemplo, com a Agenda Demo).",
        );
        return;
      }
      const novo = irPara(Date.parse(proximo.simulatedTime));
      if (proximo.motivo === "compromisso") {
        setJumpNote(`15 min antes de "${proximo.title}". Não há aviso calculado para ele nesta janela.`);
      }
      await verificar(novo);
    } catch {
      setJumpNote("Não consegui calcular o próximo alerta agora.");
    } finally {
      setJumping(false);
    }
  }, [cancelar, irPara, verificar]);

  const acceptAlert = useCallback(() => setAlert(null), []);

  /** 👎: o aviso pode voltar, mas não no minuto seguinte. */
  const rejectAlert = useCallback(() => {
    const chave = alertRef.current?.eventKey;
    if (chave) {
      avisados.current.delete(chave);
      emPausa.current.set(chave, Date.parse(timeRef.current) + PAUSA_DO_AVISO_MIN * 60_000);
    }
    setAlert(null);
  }, []);

  useEffect(() => cancelar, [cancelar]);

  return {
    time, isPlaying, speed, setSpeed, checking, alert, janela, marcos, jumping, jumpNote,
    scrub, commit, step, reset, togglePlay, jumpToNextAlert, acceptAlert, rejectAlert,
  };
}
