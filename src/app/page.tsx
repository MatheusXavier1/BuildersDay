"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChatMessage, Routine, ConsolidatedRoutineItem, PERFIL_VAZIO, type UserProfile } from "@/types/mobility";
import AgendaSection from "@/components/AgendaSection";
import ControlPanel from "@/components/ControlPanel";
import MessageInput from "@/components/MessageInput";
import MessagesArea, { type UiMessage } from "@/components/MessagesArea";
import PhoneFrame from "@/components/PhoneFrame";
import QuickChips from "@/components/QuickChips";
import RoutineSection from "@/components/RoutineSection";
import TimeControl from "@/components/TimeControl";
import WhatsAppHeader from "@/components/WhatsAppHeader";
import { formatTimeRio } from "@/lib/client-utils";
import { useGoogleCalendar } from "@/lib/use-google-calendar";
import { useSimulation } from "@/lib/use-simulation";

export default function Home() {
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [routine, setRoutine] = useState<Routine>([]);
  const [profile, setProfile] = useState<UserProfile>(PERFIL_VAZIO); // casa e lugares; só em memória
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ordem = useRef(0); // posição de cada bolha na conversa
  const proximaOrdem = useCallback(() => ++ordem.current, []);
  const sim = useSimulation(routine, proximaOrdem);
  const currentTime = sim.time;
  const googleCalendar = useGoogleCalendar(setRoutine);
  const [welcomeAdded, setWelcomeAdded] = useState(false);

  // Adicionar mensagem de boas-vindas na primeira vez
  useEffect(() => {
    if (!welcomeAdded && messages.length === 0) {
      const welcomeMessage: UiMessage = {
        role: "assistant",
        content:
          "👋 Oi! Bem-vindo ao Bora Lá, seu copiloto de mobilidade no Rio.\n\nPara começar, gostaria de saber mais sobre sua rotina:\n\n1️⃣ Onde você mora? (Endereço ou bairro)\n2️⃣ Que horário você sai de casa normalmente?\n3️⃣ Para onde você vai com mais frequência? (Trabalho, escola, faculdade, etc.)\n4️⃣ Você usa outras áreas com transporte público? (Lazer, compras, compromissos)\n\nCompartilhe esses detalhes para eu personalizar melhor os alertas de saída! 🚌",
        at: currentTime,
        seq: ++ordem.current,
      };
      setMessages([welcomeMessage]);
      setWelcomeAdded(true);
    }
  }, [welcomeAdded, messages.length, currentTime, ordem]);

  const handleSendMessage = async (content: string) => {
    if (!content.trim()) return;

    const userMessage: UiMessage = { role: "user", content, at: currentTime, seq: ++ordem.current };
    setMessages((prev) => [...prev, userMessage]);
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // a API aceita as últimas 30, só com os campos do contrato
          messages: [...messages, userMessage].slice(-30).map(({ role, content }): ChatMessage => ({ role, content })),
          simulatedTime: currentTime,
          routine,
          profile,
          channel: "web",
        }),
      });

      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || "Failed to get response");
      }

      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: data.reply, at: currentTime, seq: ++ordem.current },
      ]);
      setRoutine(data.updatedRoutine);
      setProfile(data.updatedProfile);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
      setMessages((prev) => prev.slice(0, -1));
    } finally {
      setLoading(false);
    }
  };

  const handleAgendaItems = async (items: ConsolidatedRoutineItem[]) => {
    setRoutine((prev) => {
      const updated = [...prev];
      items.forEach((newItem) => {
        const idx = updated.findIndex((r) => r.id === newItem.id);
        if (idx >= 0) updated[idx] = newItem;
        else updated.push(newItem);
      });
      return updated;
    });
  };

  const handleRemoveRoutineItem = (id: string) => {
    setRoutine((prev) => prev.filter((r) => r.id !== id));
  };

  const time = formatTimeRio(currentTime);

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900 lg:h-screen lg:overflow-hidden">
      <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-6 p-4 lg:h-full lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-10 lg:p-6">
        <div className="lg:min-h-0 lg:overflow-y-auto lg:pr-2">
          <ControlPanel
            tempo={<TimeControl sim={sim} routine={routine} />}
            agenda={
              <AgendaSection
                onItemsReceived={handleAgendaItems}
                googleConnected={googleCalendar.connected}
                googleConfigured={googleCalendar.configured}
                onGoogleDisconnect={googleCalendar.disconnect}
                notice={googleCalendar.notice}
                onDismissNotice={googleCalendar.dismissNotice}
              />
            }
            rotina={<RoutineSection routine={routine} onRemoveItem={handleRemoveRoutineItem} />}
            testes={<QuickChips onChipClick={handleSendMessage} disabled={loading} />}
          />
        </div>

        <div className="flex min-w-0 justify-center lg:items-center">
          <PhoneFrame time={time}>
            <WhatsAppHeader typing={loading} />
            <MessagesArea
              messages={messages}
              proactiveAlert={sim.alert}
              loading={loading}
              error={error}
              onAcceptAlert={sim.acceptAlert}
              onRejectAlert={sim.rejectAlert}
            />
            <MessageInput onSend={handleSendMessage} disabled={loading} />
          </PhoneFrame>
        </div>
      </div>
    </main>
  );
}
