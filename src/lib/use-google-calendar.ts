"use client";

import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";

import type { CalendarEventsResponse, CalendarStatus, Routine } from "@/types/mobility";

/**
 * Troca os itens vindos do Google pelos atuais, sem perder o que a pessoa completou
 * no chat (ponto, linha, folga). Itens de outras fontes não são tocados.
 */
function mesclar(anterior: Routine, doGoogle: Routine): Routine {
  const antigos = new Map(anterior.map((r) => [r.id, r]));
  const atualizados = doGoogle.map((novo) => {
    const antigo = antigos.get(novo.id);
    if (!antigo) return novo;
    return {
      ...novo,
      originStopId: antigo.originStopId ?? novo.originStopId,
      originLabel: antigo.originLabel ?? novo.originLabel,
      preferredLines: antigo.preferredLines.length ? antigo.preferredLines : novo.preferredLines,
      bufferMinutes: antigo.bufferMinutes,
    };
  });
  return [...anterior.filter((r) => !r.id.startsWith("gcal-")), ...atualizados];
}

const AVISOS: Record<string, string> = {
  connected: "Google Agenda conectado.",
  denied: "A permissão da Google Agenda não foi concedida.",
  error: "Não foi possível conectar o Google Agenda. Tente de novo.",
  unconfigured: "A integração com o Google Agenda não está configurada neste servidor.",
};

export function useGoogleCalendar(setRoutine: Dispatch<SetStateAction<Routine>>) {
  const [status, setStatus] = useState<CalendarStatus>({ connected: false, configured: false });
  const [notice, setNotice] = useState<string | null>(null);

  const sync = useCallback(async () => {
    try {
      const res = await fetch("/api/calendar/events", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const data: CalendarEventsResponse = await res.json();
      setStatus((s) => ({ ...s, connected: data.connected }));
      if (!data.connected) {
        setNotice("A conexão com o Google Agenda expirou. Conecte de novo.");
        return;
      }
      setRoutine((r) => mesclar(r, data.items));
      const semPonto = data.items.filter((i) => !i.originStopId).length;
      setNotice(
        `Google Agenda sincronizado: ${data.items.length} evento(s).` +
          (semPonto ? ` Para avisar a hora de sair, diga no chat o ponto de embarque (${semPonto} sem ponto).` : ""),
      );
    } catch {
      setNotice("Não consegui ler a Google Agenda agora.");
    }
  }, [setRoutine]);

  // ao abrir a página: confere a conexão e sincroniza sozinho
  useEffect(() => {
    let ativo = true;
    (async () => {
      const url = new URL(window.location.href);
      const retorno = url.searchParams.get("calendar");
      if (retorno) {
        url.searchParams.delete("calendar");
        window.history.replaceState(null, "", url);
      }
      try {
        const res = await fetch("/api/auth/google/status", { cache: "no-store" });
        const atual: CalendarStatus = await res.json();
        if (!ativo) return;
        setStatus(atual);
        if (retorno && AVISOS[retorno]) setNotice(AVISOS[retorno]);
        if (atual.connected) await sync();
      } catch {
        // sem a integração o chat segue funcionando
      }
    })();
    return () => {
      ativo = false;
    };
  }, [sync]);

  const disconnect = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/google/disconnect", { method: "POST" });
      if (!res.ok) throw new Error();
      setStatus((s) => ({ ...s, connected: false }));
      setRoutine((r) => r.filter((i) => !i.id.startsWith("gcal-")));
      setNotice("Google Agenda desconectado.");
    } catch {
      setNotice("Não consegui desconectar. Tente de novo.");
    }
  }, [setRoutine]);

  return { ...status, notice, dismissNotice: () => setNotice(null), disconnect };
}
