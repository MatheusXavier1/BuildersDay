"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { formatTimeRio } from "@/lib/client-utils";
import type { ChatMessage, ProactiveResponse } from "@/types/mobility";

/** Campos só de tela: `at` = hora simulada em que apareceu; `seq` = ordem na conversa. */
export type UiMessage = ChatMessage & { at: string; seq: number };
export type UiAlert = ProactiveResponse & { id: string; at: string; seq: number };

interface MessagesAreaProps {
  messages: UiMessage[];
  proactiveAlert: UiAlert | null;
  loading: boolean;
  error: string | null;
  onAcceptAlert: () => void;
  onRejectAlert: () => void;
}

/** Torna clicáveis os links https da resposta (ex.: o evento criado na Google Agenda). */
function comLinks(texto: string) {
  return texto.split(/(https:\/\/[^\s]+)/g).map((parte, i) =>
    i % 2 ? (
      <a key={i} href={parte} target="_blank" rel="noopener noreferrer" className="break-all text-[#027EB5] underline">
        {parte.includes("google.com/calendar") ? "Abrir na Google Agenda" : parte}
      </a>
    ) : (
      parte
    ),
  );
}

function Bolha({ minha, children }: { minha: boolean; children: ReactNode }) {
  return (
    <div className={`flex ${minha ? "justify-end pr-2" : "justify-start pl-2"}`}>
      <div
        className={`relative max-w-[85%] rounded-lg px-2.5 py-1.5 text-[14.5px] leading-snug text-[#111B21] shadow-sm ${
          minha ? "rounded-tr-none bg-[#DCF8C6]" : "rounded-tl-none bg-white"
        }`}
      >
        {/* pontinha da bolha */}
        <span
          aria-hidden
          className={`absolute top-0 h-3 w-2 ${
            minha
              ? "-right-2 bg-[#DCF8C6] [clip-path:polygon(0_0,100%_0,0_100%)]"
              : "-left-2 bg-white [clip-path:polygon(0_0,100%_0,100%_100%)]"
          }`}
        />
        {children}
      </div>
    </div>
  );
}

function Hora({ at, lida }: { at: string; lida?: boolean }) {
  return (
    <span className="float-right ml-2 mt-1.5 flex translate-y-0.5 items-center gap-1 text-[11px] leading-none text-[#667781]">
      {formatTimeRio(at)}
      {lida && (
        <span className="tracking-[-0.2em] text-[#53BDEB]" aria-label="Lida">
          ✓✓
        </span>
      )}
    </span>
  );
}

function Aviso({
  alerta,
  onAccept,
  onReject,
}: {
  alerta: UiAlert;
  onAccept: () => void;
  onReject: () => void;
}) {
  const [aberto, setAberto] = useState<string | null>(null);
  const evidencia = alerta.evidence;
  const semIa = alerta.triageModel === "nenhum";
  return (
    <Bolha minha={false}>
      <p className="mb-1 inline-block rounded bg-[#FFF3C4] px-1.5 py-0.5 text-[11px] font-semibold text-[#7A5B00]">
        ⚡ Aviso Proativo
      </p>
      <p className="whitespace-pre-wrap break-words">{alerta.alertMessage}</p>

      {evidencia && (
        <button
          onClick={() => setAberto(aberto === alerta.id ? null : alerta.id)}
          aria-expanded={aberto === alerta.id}
          className="mt-1 text-xs font-medium text-[#027EB5] hover:underline"
        >
          {aberto === alerta.id ? "▼ Ocultar evidência" : "▶ Ver evidência IA"}
        </button>
      )}
      {evidencia && aberto === alerta.id && (
        <div className="mt-1 space-y-1 rounded-md border-l-4 border-[#25D366] bg-[#F0F2F5] p-2 text-xs">
          <p><b>Nível 2 (regras):</b> {alerta.detectorModel}</p>
          <p className="break-words">
            <b>Nível 3 (triagem):</b> {semIa ? "texto automático, sem IA" : alerta.triageModel}
          </p>
          <p>
            <b>Confiança:</b> {Math.round(alerta.confidence * 100)}%{semIa && " (valor fixo)"}
          </p>
          {evidencia.programado && (
            <p>
              <b>Fonte:</b> horário programado, linha {evidencia.programado.linha}, a cada{" "}
              {evidencia.programado.headway_min} min
            </p>
          )}
          {evidencia.etas.length > 0 && (
            <p>
              <b>Previsões usadas:</b> {evidencia.etas.length} ônibus
            </p>
          )}
          {evidencia.events.length > 0 && (
            <div>
              <p><b>Eventos candidatos:</b> {evidencia.events.length}</p>
              <ul className="mt-0.5 list-disc pl-4 text-[#54656F]">
                {evidencia.events.slice(0, 3).map((e) => (
                  <li key={e.id_evento}>{e.descricao}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <Hora at={alerta.at} />
      <div className="clear-both mt-1 flex gap-2 border-t border-black/10 pt-1.5">
        <button onClick={onAccept} aria-label="Útil" title="Útil"
          className="rounded-full bg-[#F0F2F5] px-3 py-0.5 text-base hover:bg-[#D9FDD3]">
          👍
        </button>
        <button onClick={onReject} aria-label="Ignorar" title="Ignorar"
          className="rounded-full bg-[#F0F2F5] px-3 py-0.5 text-base hover:bg-[#FFE2E2]">
          👎
        </button>
      </div>
    </Bolha>
  );
}

const pilula = "mx-auto w-fit max-w-[90%] rounded-lg px-3 py-1 text-center text-xs shadow-sm";

export default function MessagesArea({
  messages,
  proactiveAlert,
  loading,
  error,
  onAcceptAlert,
  onRejectAlert,
}: MessagesAreaProps) {
  const area = useRef<HTMLDivElement>(null);

  // rola só a área de mensagens: scrollIntoView moveria a página inteira
  useEffect(() => {
    area.current?.scrollTo({ top: area.current.scrollHeight, behavior: "smooth" });
  }, [messages, proactiveAlert, loading, error]);

  const itens = [
    ...messages.map((mensagem) => ({ seq: mensagem.seq, mensagem, alerta: null })),
    ...(proactiveAlert ? [{ seq: proactiveAlert.seq, mensagem: null, alerta: proactiveAlert }] : []),
  ].sort((a, b) => a.seq - b.seq);

  return (
    <div className="wa-bg min-h-0 flex-1">
      <div ref={area} role="log" aria-label="Mensagens" className="h-full space-y-1.5 overflow-y-auto overscroll-contain px-2 py-3">
        <p className={`${pilula} bg-[#FFF3C4] text-[#54656F]`}>
          Replay de GPS gravado da SMTR · o horário mostrado é simulado
        </p>
        {itens.length === 0 && (
          <p className={`${pilula} bg-white text-[#54656F]`}>
            Pergunte sobre um ônibus ou use os testes rápidos do painel.
          </p>
        )}

        {itens.map(({ seq, mensagem, alerta }) =>
          alerta ? (
            <Aviso key={`aviso-${alerta.id}`} alerta={alerta} onAccept={onAcceptAlert} onReject={onRejectAlert} />
          ) : (
            mensagem && (
              <Bolha key={seq} minha={mensagem.role === "user"}>
                <span className="whitespace-pre-wrap break-words">{comLinks(mensagem.content)}</span>
                <Hora at={mensagem.at} lida={mensagem.role === "user"} />
              </Bolha>
            )
          ),
        )}

        {loading && (
          <Bolha minha={false}>
            <span className="flex gap-1 py-1.5" aria-label="Bora Lá está digitando">
              {[0, 150, 300].map((atraso) => (
                <span key={atraso} className="h-2 w-2 animate-bounce rounded-full bg-[#8696A0]"
                  style={{ animationDelay: `${atraso}ms` }} />
              ))}
            </span>
          </Bolha>
        )}
        {error && (
          <p role="alert" className={`${pilula} bg-[#FFE2E2] text-[#8A1C1C]`}>
            Não foi possível enviar: {error}
          </p>
        )}
      </div>
    </div>
  );
}
