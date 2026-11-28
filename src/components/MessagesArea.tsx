"use client";

import { ChatMessage, ProactiveResponse } from "@/types/mobility";
import { useState } from "react";

interface MessagesAreaProps {
  messages: ChatMessage[];
  proactiveAlert: (ProactiveResponse & { id: string }) | null;
  loading: boolean;
  onAcceptAlert: () => void;
  onRejectAlert: () => void;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
}

export default function MessagesArea({
  messages,
  proactiveAlert,
  loading,
  onAcceptAlert,
  onRejectAlert,
  messagesEndRef,
}: MessagesAreaProps) {
  const [expandedEvidence, setExpandedEvidence] = useState<string | null>(null);

  return (
    <div className="flex-1 overflow-y-auto bg-gradient-to-b from-blue-50 to-slate-50 p-4 space-y-3">
      <div className="max-w-2xl mx-auto space-y-3">
        {messages.length === 0 && !proactiveAlert && (
          <div className="text-center text-slate-400 py-8">
            <p className="text-sm">Comece uma conversa ou aguarde alertas proativos...</p>
          </div>
        )}

        {messages.map((msg, idx) => (
          <div key={idx} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-xs lg:max-w-sm px-4 py-2.5 rounded-2xl text-sm ${
                msg.role === "user"
                  ? "bg-green-200 text-gray-900"
                  : "bg-white text-gray-900 border border-gray-200"
              }`}
            >
              <p className="whitespace-pre-wrap break-words">{msg.content}</p>
            </div>
          </div>
        ))}

        {proactiveAlert && (
          <div className="flex justify-start">
            <div className="max-w-xs lg:max-w-sm bg-white border-l-4 border-orange-500 rounded-lg overflow-hidden shadow-md">
              <div className="bg-orange-50 px-4 py-2">
                <div className="flex items-center gap-2">
                  <span className="inline-block px-2 py-1 bg-orange-500 text-white text-xs font-bold rounded">
                    ⚠️ Aviso Proativo
                  </span>
                </div>
              </div>

              <div className="px-4 py-3 space-y-2">
                <p className="text-sm font-medium text-gray-900">{proactiveAlert.alertMessage}</p>

                {proactiveAlert.evidence && (
                  <button
                    onClick={() =>
                      setExpandedEvidence(
                        expandedEvidence === proactiveAlert.id ? null : proactiveAlert.id
                      )
                    }
                    className="text-xs text-blue-600 hover:underline font-medium"
                  >
                    {expandedEvidence === proactiveAlert.id ? "▼ Ocultar" : "▶ Ver evidência IA"}
                  </button>
                )}

                {expandedEvidence === proactiveAlert.id && proactiveAlert.evidence && (
                  <div className="mt-2 bg-blue-50 p-3 rounded text-xs space-y-1.5 border border-blue-300">
                    <div>
                      <strong className="text-blue-900">Nível 2 (Determinístico):</strong>{" "}
                      <span className="text-gray-700">{proactiveAlert.detectorModel}</span>
                    </div>
                    <div>
                      <strong className="text-blue-900">Nível 3 (Triagem):</strong>{" "}
                      <span className="text-gray-700">
                        {proactiveAlert.triageModel === "nenhum" ? "automático" : proactiveAlert.triageModel}
                      </span>
                    </div>
                    <div>
                      <strong className="text-blue-900">Confiança:</strong>{" "}
                      <span className="text-gray-700">
                        {(proactiveAlert.confidence * 100).toFixed(0)}%
                      </span>
                    </div>
                    {proactiveAlert.evidence.events.length > 0 && (
                      <div>
                        <strong className="text-blue-900">Eventos:</strong>{" "}
                        <span className="text-gray-700">{proactiveAlert.evidence.events.length} detectados</span>
                      </div>
                    )}
                    {proactiveAlert.evidence.etas.length > 0 && (
                      <div>
                        <strong className="text-blue-900">ETAs:</strong>{" "}
                        <span className="text-gray-700">{proactiveAlert.evidence.etas.length} ônibus</span>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex gap-2 mt-3">
                  <button
                    onClick={onAcceptAlert}
                    className="flex-1 px-3 py-2 bg-green-500 hover:bg-green-600 text-white text-xs font-medium rounded transition"
                  >
                    👍 Útil
                  </button>
                  <button
                    onClick={onRejectAlert}
                    className="flex-1 px-3 py-2 bg-gray-300 hover:bg-gray-400 text-gray-900 text-xs font-medium rounded transition"
                  >
                    👎 Ignorar
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {loading && (
          <div className="flex justify-start">
            <div className="bg-white border border-gray-200 rounded-2xl px-4 py-3">
              <div className="flex gap-1">
                <div className="w-2 h-2 rounded-full bg-gray-400 animate-bounce"></div>
                <div className="w-2 h-2 rounded-full bg-gray-400 animate-bounce delay-100"></div>
                <div className="w-2 h-2 rounded-full bg-gray-400 animate-bounce delay-200"></div>
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>
    </div>
  );
}
