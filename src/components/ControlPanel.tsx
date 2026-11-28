import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";

interface ControlPanelProps {
  tempo: ReactNode;
  agenda: ReactNode;
  rotina: ReactNode;
  testes: ReactNode;
}

function Cartao({ titulo, children }: { titulo?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
      {titulo && <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">{titulo}</h2>}
      {children}
    </section>
  );
}

/** Painel de controle da demo, fora do celular. */
export default function ControlPanel({ tempo, agenda, rotina, testes }: ControlPanelProps) {
  return (
    <aside aria-label="Painel de controle" className="space-y-3">
      <header className="flex items-center gap-3">
        <div aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full overflow-hidden">
          <Image src="/boralá-icon.png" alt="Bora Lá icon" width={40} height={40} className="w-full h-full object-cover" priority />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-extrabold leading-tight tracking-tight text-slate-900">Bora Lá</h1>
          <p className="text-xs text-slate-600">Seu copiloto de mobilidade no Rio</p>
        </div>
        {/* abre em outra aba para não apagar a conversa, que vive só em memória */}
        <Link href="/operador" target="_blank" className="text-right text-xs text-slate-500 underline hover:text-slate-800">
          Painel SMTR · Nível 3
        </Link>
      </header>

      <section aria-label="Tempo simulado (hora do Rio)" className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        {tempo}
      </section>
      <Cartao titulo="Agenda">{agenda}</Cartao>
      <Cartao>{rotina}</Cartao>
      <Cartao titulo="Testes rápidos">{testes}</Cartao>
    </aside>
  );
}
