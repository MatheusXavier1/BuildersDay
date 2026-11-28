"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { decisoesCsv } from "@/lib/decisions-csv";
import { formatTimeRio } from "@/lib/client-utils";
import type { DecisaoHumana, DecisionRow, DetectedEvent, TriageResponse } from "@/types/mobility";

const INICIO = Date.parse("2026-01-03T13:15:00Z"); // 10:15 no Rio
const FIM = Date.parse("2026-01-03T14:10:00Z"); // 11:10: fim do replay

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

const TIPOS: Record<DetectedEvent["tipo"], string> = {
  atraso: "Atraso",
  comboio: "Comboio",
  buraco: "Buraco de intervalo",
  desvio: "Desvio",
  viagem_nao_saiu: "Viagem não saiu",
};
const ROTULOS: Record<DecisaoHumana, string> = { aceitou: "Aceito", rejeitou: "Rejeitado", ajustou: "Ajustado" };

const porcento = (n: number) => `${Math.round(n * 100)}%`;

async function lerJson<T>(resposta: Response): Promise<T> {
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new Error((corpo as { error?: string }).error ?? `Erro ${resposta.status}`);
  return corpo as T;
}

export default function Operador() {
  const [agora, setAgora] = useState(INICIO);
  const [eventos, setEventos] = useState<DetectedEvent[]>([]);
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [triagens, setTriagens] = useState<Record<string, TriageResponse>>({});
  const [decisoes, setDecisoes] = useState<Record<string, DecisionRow>>({});
  const [avaliando, setAvaliando] = useState<string | null>(null);
  const [operador, setOperador] = useState("");
  const [texto, setTexto] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    fetch(`/api/triage?t=${iso(agora)}`)
      .then((r) => lerJson<{ events: DetectedEvent[] }>(r))
      .then((j) => ativo && setEventos(j.events))
      .catch((e: Error) => ativo && setErro(e.message));
    return () => {
      ativo = false;
    };
  }, [agora]);

  const evento = eventos.find((e) => e.id_evento === selecionado) ?? null;
  const triagem = evento ? triagens[evento.id_evento] : undefined;
  const decisao = evento ? decisoes[evento.id_evento] : undefined;
  const linhas = Object.values(decisoes).sort((a, b) => a.decidido_em.localeCompare(b.decidido_em));

  function abrir(id: string) {
    setSelecionado(id);
    setErro(null);
    setTexto(decisoes[id]?.texto_final ?? triagens[id]?.suggestedMessage ?? "");
  }

  async function avaliar(id: string) {
    setAvaliando(id);
    setErro(null);
    try {
      const r = await lerJson<TriageResponse>(
        await fetch("/api/triage", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id_evento: id }),
        }),
      );
      setTriagens((atual) => ({ ...atual, [id]: r }));
      setTexto(r.suggestedMessage ?? "");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setAvaliando(null);
    }
  }

  async function decidir(decision: "aceitar" | "rejeitar" | "ajustar") {
    if (!triagem) return;
    setSalvando(true);
    setErro(null);
    try {
      // ao rejeitar um "avisar" nada é publicado; o texto só vai quando o operador quer publicar o dele
      const linha = await lerJson<DecisionRow>(
        await fetch("/api/decisions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ decision, operator: operador, finalMessage: texto.trim() || null, triage: triagem }),
        }),
      );
      setDecisoes((atual) => ({ ...atual, [linha.id_evento]: linha }));
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  // gera o arquivo com as decisões desta aba: não depende da memória do servidor
  function exportar() {
    const url = URL.createObjectURL(new Blob([decisoesCsv(linhas)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "decisoes.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const botao = "rounded-lg px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="flex flex-wrap items-center gap-3 bg-emerald-900 px-4 py-3 text-white">
        <div className="mr-auto">
          <h1 className="text-lg font-bold">Operação · Triagem de alertas</h1>
          <p className="text-xs text-emerald-100">
            Replay de GPS gravado. Os eventos são candidatos: quem decide é você.{" "}
            <Link href="/" className="underline">Voltar ao chat</Link>
          </p>
        </div>
        <span className="rounded-lg bg-emerald-950 px-3 py-1 font-mono text-lg" title="Relógio simulado (Rio)">
          🕒 {formatTimeRio(iso(agora))}
        </span>
        <button className={`${botao} bg-white text-emerald-900`} disabled={agora >= FIM}
          onClick={() => setAgora((t) => Math.min(t + 5 * 60_000, FIM))}>
          +5 min
        </button>
        <button className={`${botao} bg-amber-300 text-slate-900`} disabled={!linhas.length} onClick={exportar}>
          Baixar decisoes.csv ({linhas.length})
        </button>
      </header>

      <div className="mx-auto grid max-w-6xl gap-4 p-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section aria-label="Eventos candidatos">
          <h2 className="mb-2 text-sm font-semibold text-slate-600">
            {eventos.length} candidato(s) até {formatTimeRio(iso(agora))}
          </h2>
          <ul className="max-h-[75vh] space-y-2 overflow-y-auto">
            {eventos.map((e) => (
              <li key={e.id_evento}>
                <button onClick={() => abrir(e.id_evento)} disabled={avaliando !== null || salvando}
                  className={`w-full rounded-lg border bg-white p-3 text-left text-sm ${
                    e.id_evento === selecionado ? "border-emerald-700 ring-2 ring-emerald-700" : "border-slate-200"
                  }`}>
                  <span className="flex justify-between gap-2 font-semibold">
                    <span>{TIPOS[e.tipo]} · linha {e.servico}</span>
                    <span className="font-mono">{formatTimeRio(e.detectado_em)}</span>
                  </span>
                  <span className="mt-1 block text-slate-600">{e.descricao}</span>
                  <span className="mt-1 block text-xs text-slate-500">
                    Detector: {porcento(e.confianca)}
                    {decisoes[e.id_evento] && ` · ✔ ${ROTULOS[decisoes[e.id_evento].decisao_humana]}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="Triagem" className="space-y-3">
          {erro && <p role="alert" className="rounded-lg bg-red-100 p-3 text-sm text-red-800">{erro}</p>}
          {!evento ? (
            <p className="rounded-lg bg-white p-6 text-sm text-slate-600">Escolha um evento na lista.</p>
          ) : (
            <>
              <article className="rounded-lg bg-white p-4 text-sm">
                <h3 className="font-semibold">Nível 2 · detector por regras ({evento.modelo_detector})</h3>
                <p className="mt-2">{evento.descricao}</p>
                <p className="mt-2 rounded bg-slate-100 p-2 text-slate-700">{evento.evidencia}</p>
                <p className="mt-2 text-xs text-slate-500">
                  {evento.id_evento} · confiança do detector {porcento(evento.confianca)}
                </p>
              </article>

              {!triagem ? (
                <button className={`${botao} bg-emerald-700 text-white`} disabled={avaliando !== null}
                  onClick={() => avaliar(evento.id_evento)}>
                  {avaliando ? "Gemini avaliando a evidência…" : "Avaliar com IA (Nível 3)"}
                </button>
              ) : (
                <article className="space-y-3 rounded-lg bg-white p-4 text-sm">
                  <h3 className="font-semibold">Nível 3 · triagem por {triagem.triageModel}</h3>
                  <p>
                    <span className={`rounded px-2 py-1 font-semibold ${
                      triagem.shouldAlert ? "bg-amber-200" : "bg-slate-200"
                    }`}>
                      {triagem.shouldAlert ? "Recomenda avisar" : "Recomenda não avisar"}
                    </span>{" "}
                    confiança {porcento(triagem.confidence)}
                  </p>
                  <p><b>Justificativa:</b> {triagem.rationale}</p>
                  {triagem.suggestedMessage && <p><b>Texto sugerido:</b> {triagem.suggestedMessage}</p>}

                  <label className="block">
                    <span className="font-semibold">Texto ao passageiro (para ajustar)</span>
                    <textarea className="mt-1 w-full rounded-lg border border-slate-300 p-2" rows={3} maxLength={500}
                      value={texto} onChange={(e) => setTexto(e.target.value)} />
                  </label>
                  <label className="block">
                    <span className="font-semibold">Seu nome (operador)</span>
                    <input className="mt-1 w-full rounded-lg border border-slate-300 p-2" maxLength={80}
                      value={operador} onChange={(e) => setOperador(e.target.value)} />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button className={`${botao} bg-emerald-700 text-white`}
                      disabled={salvando || !operador.trim()} onClick={() => decidir("aceitar")}>
                      Aceitar
                    </button>
                    <button className={`${botao} bg-red-700 text-white`}
                      disabled={salvando || !operador.trim()} onClick={() => decidir("rejeitar")}>
                      Rejeitar
                    </button>
                    <button className={`${botao} bg-sky-700 text-white`}
                      disabled={salvando || !operador.trim() || !texto.trim() || texto.trim() === triagem.suggestedMessage}
                      onClick={() => decidir("ajustar")}>
                      Ajustar com este texto
                    </button>
                  </div>
                  <p className="text-xs text-slate-500">
                    {triagem.shouldAlert
                      ? "Aceitar publica o texto sugerido; rejeitar não publica nada."
                      : "Aceitar mantém sem aviso; rejeitar com texto preenchido registra o seu aviso."}
                  </p>
                  {decisao && (
                    <p role="status" className="rounded-lg bg-emerald-100 p-2 text-emerald-900">
                      Registrado: <b>{ROTULOS[decisao.decisao_humana]}</b> por {decisao.operador}.{" "}
                      {decisao.texto_final ? `Texto final: ${decisao.texto_final}` : "Sem aviso ao público."}
                    </p>
                  )}
                </article>
              )}
            </>
          )}
          <p className="text-xs text-slate-500">
            As decisões ficam na memória desta aba e do servidor. Baixe o CSV antes de recarregar ou fechar a página.
          </p>
        </section>
      </div>
    </main>
  );
}
