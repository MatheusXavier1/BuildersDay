"use client";

import { useState } from "react";

interface MessageInputProps {
  onSend: (message: string) => void;
  disabled: boolean;
}

const traco = {
  width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round",
} as const;

/** Barra de digitação. Emoji, clipe, câmera e microfone são decorativos. */
export default function MessageInput({ onSend, disabled }: MessageInputProps) {
  const [input, setInput] = useState("");
  const temTexto = input.trim().length > 0;

  const enviar = () => {
    if (!temTexto || disabled) return;
    onSend(input);
    setInput("");
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        enviar();
      }}
      className="flex shrink-0 items-center gap-1.5 bg-[#ECE5DD] px-2 pb-4 pt-1.5"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full bg-white px-3 py-2.5 text-[#8696A0] shadow-sm">
        <svg aria-hidden {...traco} className="shrink-0">
          <circle cx="12" cy="12" r="9" />
          <path d="M8.5 14.5c.9 1.1 2.1 1.7 3.5 1.7s2.6-.6 3.5-1.7M9 9.5h.01M15 9.5h.01" />
        </svg>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Mensagem"
          aria-label="Mensagem"
          maxLength={500}
          disabled={disabled}
          className="min-w-0 flex-1 bg-transparent text-[15px] text-[#111B21] outline-none placeholder:text-[#8696A0] disabled:opacity-60"
        />
        <svg aria-hidden {...traco} className="shrink-0 -rotate-45">
          <path d="M20 11.5 12.3 19a5 5 0 0 1-7-7l8-8a3.4 3.4 0 0 1 4.8 4.8l-7.9 7.9a1.7 1.7 0 0 1-2.4-2.4L15 7.2" />
        </svg>
        <svg aria-hidden {...traco} className="shrink-0">
          <path d="M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
          <circle cx="12" cy="13.2" r="3.3" />
        </svg>
      </div>
      <button
        type="submit"
        disabled={disabled || !temTexto}
        aria-label={temTexto ? "Enviar" : "Microfone (decorativo)"}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#00A884] text-white shadow-sm disabled:cursor-default"
      >
        {temTexto ? (
          <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
            <path d="M3 20.5 21.5 12 3 3.5v6.6L15 12 3 13.9v6.6Z" />
          </svg>
        ) : (
          <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-5a3.5 3.5 0 0 0-7 0v5A3.5 3.5 0 0 0 12 15Zm6-3.5a6 6 0 0 1-12 0H4.2a7.8 7.8 0 0 0 6.9 7.7V22h1.8v-2.8a7.8 7.8 0 0 0 6.9-7.7H18Z" />
          </svg>
        )}
      </button>
    </form>
  );
}
