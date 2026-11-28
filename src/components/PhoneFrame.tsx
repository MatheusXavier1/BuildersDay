import type { ReactNode } from "react";

/** Moldura de smartphone. A altura é travada: só o conteúdo interno pode rolar. */
export default function PhoneFrame({ time, children }: { time: string; children: ReactNode }) {
  return (
    <div className="mx-auto flex h-[85dvh] min-h-[560px] w-full max-w-[400px] flex-col rounded-[3rem] border-[10px] border-neutral-900 bg-neutral-900 shadow-2xl ring-1 ring-neutral-700 lg:h-[calc(100vh-3rem)] lg:max-h-[820px] lg:min-h-0 lg:w-[400px]">
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[2.4rem] bg-[#075E54]">
        {/* barra de status com a hora simulada e Dynamic Island */}
        <div className="relative flex h-10 shrink-0 items-center justify-between px-6 text-white">
          <span className="text-sm font-semibold tabular-nums" aria-label={`Hora simulada ${time}`}>
            {time}
          </span>
          <span aria-hidden className="absolute left-1/2 top-2 h-6 w-24 -translate-x-1/2 rounded-full bg-black" />
          <span aria-hidden className="flex items-center gap-1.5">
            <svg width="17" height="11" viewBox="0 0 17 11" fill="currentColor">
              <rect x="0" y="8" width="3" height="3" rx=".6" />
              <rect x="4.5" y="5.5" width="3" height="5.5" rx=".6" />
              <rect x="9" y="3" width="3" height="8" rx=".6" />
              <rect x="13.5" y="0" width="3" height="11" rx=".6" />
            </svg>
            <svg width="25" height="12" viewBox="0 0 25 12" fill="none">
              <rect x=".5" y=".5" width="21" height="11" rx="3" stroke="currentColor" opacity=".5" />
              <rect x="2" y="2" width="15" height="8" rx="1.6" fill="currentColor" />
              <path d="M23 4v4c.9-.3 1.5-1.1 1.5-2S23.9 4.3 23 4Z" fill="currentColor" opacity=".5" />
            </svg>
          </span>
        </div>
        {children}
      </div>
    </div>
  );
}
