"use client";

import { useState, useRef } from "react";
import { ConsolidatedRoutineItem } from "@/types/mobility";

interface AgendaModalProps {
  isOpen: boolean;
  onClose: () => void;
  onItemsReceived: (items: ConsolidatedRoutineItem[]) => void;
}

export default function AgendaModal({ isOpen, onClose, onItemsReceived }: AgendaModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDemoAgenda = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/calendar/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ demo: true }),
      });

      if (!res.ok) throw new Error("Failed to load demo agenda");

      const data = await res.json();
      onItemsReceived(data.items);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLoading(true);
    setError(null);

    try {
      const ics = await file.text();
      const res = await fetch("/api/calendar/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ics }),
      });

      if (!res.ok) throw new Error("Failed to parse calendar");

      const data = await res.json();
      onItemsReceived(data.items);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg shadow-xl p-6 max-w-sm w-full mx-4">
        <h2 className="text-lg font-bold text-gray-900 mb-4">📅 Adicionar Agenda</h2>

        <div className="space-y-3">
          <button
            onClick={handleDemoAgenda}
            disabled={loading}
            className="w-full px-4 py-2.5 bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 disabled:opacity-50 text-white font-medium rounded-lg transition"
          >
            {loading ? "Carregando..." : "🔗 Conectar Google Agenda (Demo)"}
          </button>

          <div className="relative">
            <input
              ref={fileInputRef}
              type="file"
              accept=".ics"
              onChange={handleFileUpload}
              disabled={loading}
              className="hidden"
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={loading}
              className="w-full px-4 py-2.5 bg-gray-100 hover:bg-gray-200 disabled:opacity-50 text-gray-900 font-medium rounded-lg transition border border-gray-300"
            >
              {loading ? "Processando..." : "📄 Carregar arquivo .ics"}
            </button>
          </div>

          {error && <div className="text-xs text-red-600 bg-red-50 p-2 rounded">{error}</div>}

          <button
            onClick={onClose}
            disabled={loading}
            className="w-full px-4 py-2 bg-gray-200 hover:bg-gray-300 disabled:opacity-50 text-gray-900 font-medium rounded-lg transition"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
