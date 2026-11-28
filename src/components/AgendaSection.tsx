"use client";

import { useRef, useState } from "react";

import type { ConsolidatedRoutineItem } from "@/types/mobility";

interface AgendaSectionProps {
  onItemsReceived: (items: ConsolidatedRoutineItem[]) => void;
  googleConnected: boolean;
  googleConfigured: boolean;
  onGoogleDisconnect: () => void;
  notice: string | null;
  onDismissNotice: () => void;
}

const secundario =
  "flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 transition hover:bg-slate-100 disabled:opacity-50";

export default function AgendaSection({
  onItemsReceived,
  googleConnected,
  googleConfigured,
  onGoogleDisconnect,
  notice,
  onDismissNotice,
}: AgendaSectionProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const importar = async (montarCorpo: () => Promise<object>, falha: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/calendar/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(await montarCorpo()),
      });
      if (!res.ok) throw new Error(falha);
      const data = await res.json();
      onItemsReceived(data.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : falha);
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // permite enviar o mesmo arquivo de novo
    if (file) void importar(async () => ({ ics: await file.text() }), "Não consegui ler o arquivo .ics.");
  };

  return (
    <div className="space-y-2">
      {googleConnected ? (
        <div className="flex items-center gap-2 rounded-lg border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-900">
          <span className="h-2 w-2 shrink-0 rounded-full bg-green-500" aria-hidden />
          <span className="flex-1 font-semibold">Google Agenda ✓</span>
          <button onClick={onGoogleDisconnect} className="text-xs font-semibold underline">
            Desconectar
          </button>
        </div>
      ) : (
        <>
          {googleConfigured ? (
            // navegação completa: o servidor redireciona para o consentimento do Google
            <a
              href="/api/auth/google"
              className="block rounded-lg bg-blue-600 px-4 py-1.5 text-center text-sm font-semibold text-white transition hover:bg-blue-700"
            >
              Conectar Google Agenda
            </a>
          ) : (
            <button disabled className="w-full rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-semibold text-white opacity-50">
              Conectar Google Agenda
            </button>
          )}
          <p className="text-xs text-slate-500">
            {googleConfigured
              ? "Conectar recarrega a página e limpa a conversa. Os títulos dos eventos são enviados ao Gemini para responder."
              : "Integração ainda não configurada neste servidor."}
          </p>
        </>
      )}

      <div className="flex gap-2">
        <button
          onClick={() => importar(async () => ({ demo: true }), "Não consegui carregar a agenda demo.")}
          disabled={loading}
          className={secundario}
        >
          🧪 Agenda Demo
        </button>
        <input ref={fileInputRef} type="file" accept=".ics" onChange={handleFileUpload} className="hidden" />
        <button onClick={() => fileInputRef.current?.click()} disabled={loading} className={secundario}>
          📄 Carregar .ics
        </button>
      </div>

      {loading && <p className="text-xs text-slate-500">Carregando agenda...</p>}
      {error && <p role="alert" className="rounded bg-red-50 p-2 text-xs text-red-700">{error}</p>}
      {notice && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 p-2 text-xs text-sky-900">
          <span className="flex-1">{notice}</span>
          <button onClick={onDismissNotice} aria-label="Fechar aviso" className="font-bold">
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
