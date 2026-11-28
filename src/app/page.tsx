"use client";

import { useState, useEffect, useRef } from "react";
import { ChatMessage, Routine, ProactiveResponse, ConsolidatedRoutineItem } from "@/types/mobility";
import { simulatedNow } from "@/types/mobility";
import ChatHeader from "@/components/ChatHeader";
import MessagesArea from "@/components/MessagesArea";
import QuickChips from "@/components/QuickChips";
import MessageInput from "@/components/MessageInput";
import AgendaModal from "@/components/AgendaModal";
import RoutineDrawer from "@/components/RoutineDrawer";

const SIMULATED_START = "2026-01-03T13:15:00Z"; // 10:15 Rio time

export default function Home() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [routine, setRoutine] = useState<Routine>([]);
  const [notifiedKeys, setNotifiedKeys] = useState<string[]>([]);
  const [simStart, setSimStart] = useState(SIMULATED_START);
  const [realStart, setRealStart] = useState(0);
  const [speed] = useState(1);
  const [mounted, setMounted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [showAgendaModal, setShowAgendaModal] = useState(false);
  const [showRoutineDrawer, setShowRoutineDrawer] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(SIMULATED_START);
  const [proactiveAlert, setProactiveAlert] = useState<(ProactiveResponse & { id: string }) | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, proactiveAlert]);

  const handleAddMinutes = async (minutes: number) => {
    const newSimStart = new Date(new Date(simStart).getTime() + minutes * 60 * 1000)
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

    const userMessage: ChatMessage = { role: "user", content };
    setMessages((prev) => [...prev, userMessage]);
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [...messages, userMessage],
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
      setMessages((prev) => [...prev, { role: "assistant", content: data.reply }]);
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

  return (
    <div className="flex flex-col h-screen bg-gradient-to-br from-slate-100 to-slate-50">
      <ChatHeader
        currentTime={currentTime}
        isPlaying={isPlaying}
        onPlayPause={() => setIsPlaying(!isPlaying)}
        onAddMinutes={handleAddMinutes}
        onAgendaClick={() => setShowAgendaModal(true)}
        onRoutineClick={() => setShowRoutineDrawer(true)}
        routineCount={routine.length}
      />

      <MessagesArea
        messages={messages}
        proactiveAlert={proactiveAlert}
        loading={loading}
        onAcceptAlert={handleAcceptProactiveAlert}
        onRejectAlert={handleRejectProactiveAlert}
        messagesEndRef={messagesEndRef}
      />

      <QuickChips onChipClick={handleSendMessage} disabled={loading} />

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-2 mx-4 rounded">
          {error}
        </div>
      )}

      <MessageInput onSend={handleSendMessage} disabled={loading} />

      <AgendaModal
        isOpen={showAgendaModal}
        onClose={() => setShowAgendaModal(false)}
        onItemsReceived={handleAgendaItems}
      />

      <RoutineDrawer
        isOpen={showRoutineDrawer}
        onClose={() => setShowRoutineDrawer(false)}
        routine={routine}
        onRemoveItem={handleRemoveRoutineItem}
      />
    </div>
  );
}
