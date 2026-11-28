import Image from "next/image";

const icone = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "currentColor" } as const;

/** Cabeçalho da conversa. Voltar, câmera, telefone e menu são apenas decorativos. */
export default function WhatsAppHeader({ typing }: { typing: boolean }) {
  return (
    <div className="flex shrink-0 items-center gap-2 bg-[#075E54] px-2 pb-2.5 pt-1 text-white">
      <svg aria-hidden {...icone}>
        <path d="M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20v-2Z" />
      </svg>
      <div className="relative shrink-0">
        <div aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full overflow-hidden">
          <Image src="/boralá-icon.png" alt="Bora Lá icon" width={40} height={40} className="w-full h-full object-cover" priority />
        </div>
        <svg className="absolute -bottom-0.5 -right-0.5" width="16" height="16" viewBox="0 0 24 24" role="img" aria-label="Verificado">
          <circle cx="12" cy="12" r="11" fill="#1DA1F2" stroke="#075E54" strokeWidth="2" />
          <path d="m7 12.5 3.2 3.2L17 9" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <div className="min-w-0 flex-1 leading-tight">
        <p className="truncate text-base font-semibold">Bora Lá</p>
        <p className="text-xs text-white/80" role="status">
          {typing ? "digitando..." : "online"}
        </p>
      </div>
      <div aria-hidden className="flex items-center gap-4 pr-1">
        <svg {...icone}>
          <path d="M17 10.500V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.500l4 4v-11l-4 4Z" />
        </svg>
        <svg {...icone}>
          <path d="M6.600 10.800c1.400 2.800 3.800 5.200 6.600 6.600l2.200-2.200c.3-.3.700-.4 1-.2 1.100.4 2.300.6 3.600.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1C10.600 21 3 13.400 3 4c0-.6.4-1 1-1h3.500c.6 0 1 .4 1 1 0 1.200.2 2.400.6 3.600.1.4 0 .7-.2 1l-2.300 2.200Z" />
        </svg>
        <svg {...icone}>
          <circle cx="12" cy="5" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="12" cy="19" r="2" />
        </svg>
      </div>
    </div>
  );
}
