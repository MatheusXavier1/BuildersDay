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
    <div className="bg-white border-t border-gray-200 px-4 py-3 flex gap-2 overflow-x-auto scrollbar-hide">
      <div className="max-w-2xl mx-auto flex gap-2 w-full">
        {QUICK_MESSAGES.map((msg, idx) => (
          <button
            key={idx}
            onClick={() => onChipClick(msg)}
            disabled={disabled}
            className="whitespace-nowrap px-3 py-2 bg-gradient-to-r from-blue-100 to-blue-50 hover:from-blue-200 hover:to-blue-100 disabled:opacity-50 disabled:cursor-not-allowed text-xs text-blue-900 font-medium rounded-full transition border border-blue-200"
          >
            {msg}
          </button>
        ))}
      </div>
    </div>
  );
}
