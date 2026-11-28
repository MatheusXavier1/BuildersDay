"use client";

interface QuickChipsProps {
  onChipClick: (message: string) => void;
  disabled: boolean;
}

const QUICK_MESSAGES = [
  "Onde está o 371?",
  "Qual ônibus pego pra Praça Tiradentes?",
  "Tenho aula todo dia às 11:30 pegando o 371",
  "Hoje tenho um médico diferente às 11:25",
];

export default function QuickChips({ onChipClick, disabled }: QuickChipsProps) {
  return (
    <div className="flex flex-wrap gap-2">
      {QUICK_MESSAGES.map((msg) => (
        <button
          key={msg}
          onClick={() => onChipClick(msg)}
          disabled={disabled}
          className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-left text-xs font-medium text-emerald-900 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {msg}
        </button>
      ))}
    </div>
  );
}
