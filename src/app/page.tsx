"use client";

import { useState, useEffect, useRef } from "react";
import { ChatMessage, Routine, ProactiveResponse, ConsolidatedRoutineItem } from "@/types/mobility";
import { simulatedNow } from "@/types/mobility";
import AgendaSection from "@/components/AgendaSection";
import ControlPanel from "@/components/ControlPanel";
import MessageInput from "@/components/MessageInput";
import MessagesArea, { type UiAlert, type UiMessage } from "@/components/MessagesArea";
import PhoneFrame from "@/components/PhoneFrame";
import QuickChips from "@/components/QuickChips";
import RoutineSection from "@/components/RoutineSection";
import WhatsAppHeader from "@/components/WhatsAppHeader";
import { formatTimeRio } from "@/lib/client-utils";
import { useGoogleCalendar } from "@/lib/use-google-calendar";

const SIMULATED_START = "2026-01-03T13:15:00Z"; // 10:15 Rio time

export default function Home() {
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [routine, setRoutine] = useState<Routine>([]);
  const [notifiedKeys, setNotifiedKeys] = useState<string[]>([]);
  const [simStart, setSimStart] = useState(SIMULATED_START);
  const [realStart, setRealStart] = useState(0);
  const [speed] = useState(1);
  const [mounted, setMounted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(SIMULATED_START);
  const [proactiveAlert, setProactiveAlert] = useState<UiAlert | null>(null);
  const ordem = useRef(0); // posição de cada bolha na conversa
  const googleCalendar = useGoogleCalendar(setRoutine);

  useEffect(() => {
    if (realStart === 0) {
      // Initializing realStart with current time on mount
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRealStart(Date.now());
      setMounted(true);
    }
  }, [realStart]);

  useEffect(() => {
    if (!mounted) return;
    // Synchronizing simulated clock is a valid use case for setState in effect
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCurrentTime(simulatedNow({ simStart, realStart, speed }));
  }, [simStart, realStart, speed, mounted]);

  useEffect(() => {
    if (!isPlaying) return;
    const interval = setInterval(() => {
      setCurrentTime(() =>
        simulatedNow({ simStart, realStart, speed })
      );
    }, 100);
    return () => clearInterval(interval);
  }, [isPlaying, simStart, realStart, speed]);

  const handleAddMinutes = async (minutes: number) => {
    // parte da hora exibida: depois de um Play/Pause ela está à frente de simStart
    const newSimStart = new Date(new Date(currentTime).getTime() + minutes * 60 * 1000)
      .toISOString()
      .replace(/\.\d{3}Z$/, "Z");
    // eslint-disable-next-line react-hooks/purity
    const newRealStart = Date.now(); // Reset to prevent real time drift in event handler
    setSimStart(newSimStart);
    setRealStart(newRealStart);
    const newTime = simulatedNow({ simStart: newSimStart, realStart: newRealStart, speed });
    await checkProactive(newTime);
  };

  const checkProactive = async (time: string) => {
    try {
      const res = await fetch("/api/proactive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          simulatedTime: time,
          routine,
          notifiedKeys,
        }),
      });

      if (!res.ok) return;
      const data: ProactiveResponse = await res.json();

      if (data.shouldNotify && !notifiedKeys.includes(data.eventKey || "")) {
        setProactiveAlert({
          ...data,
          id: Date.now().toString(),
          at: time,
          seq: ++ordem.current,
        });
        if (data.eventKey) {
          setNotifiedKeys((prev) => [...prev, data.eventKey!]);
        }
      }
    } catch (err) {
      console.error("Proactive check failed:", err);
    }
  };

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

  const handleAcceptProactiveAlert = () => {
    setProactiveAlert(null);
  };

  const handleRejectProactiveAlert = () => {
    if (proactiveAlert?.eventKey) {
      setNotifiedKeys((prev) => prev.filter((k) => k !== proactiveAlert.eventKey));
    }
    setProactiveAlert(null);
  };

  const handlePlayPause = () => {
    // ao retomar, o relógio continua da hora exibida, sem somar o tempo em pausa
    if (!isPlaying) {
      setSimStart(currentTime);
      setRealStart(Date.now());
    }
    setIsPlaying(!isPlaying);
  };

  const time = formatTimeRio(currentTime);

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900 lg:h-screen lg:overflow-hidden">
      <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-6 p-4 lg:h-full lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-10 lg:p-6">
        <div className="lg:min-h-0 lg:overflow-y-auto lg:pr-2">
          <ControlPanel
            time={time}
            isPlaying={isPlaying}
            onPlayPause={handlePlayPause}
            onAddMinutes={handleAddMinutes}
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
              proactiveAlert={proactiveAlert}
              loading={loading}
              error={error}
              onAcceptAlert={handleAcceptProactiveAlert}
              onRejectAlert={handleRejectProactiveAlert}
            />
            <MessageInput onSend={handleSendMessage} disabled={loading} />
          </PhoneFrame>
        </div>
      </div>
    </main>
  );
}
