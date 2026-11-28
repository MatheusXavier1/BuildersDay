import { readFileSync } from "node:fs";
import path from "node:path";

import { ReplayBundle } from "@/types/mobility";

let cache: ReplayBundle | null = null;

/**
 * Carrega e valida o replay-bundle.json uma única vez por instância.
 * Lido do disco (e não por `import`) para o TypeScript não inferir o tipo de um JSON grande.
 * O arquivo entra na função da Vercel via `outputFileTracingIncludes` (next.config.ts).
 */
export function getBundle(): ReplayBundle {
  if (!cache) {
    const arquivo = path.join(process.cwd(), "src", "data", "replay-bundle.json");
    cache = ReplayBundle.parse(JSON.parse(readFileSync(arquivo, "utf8")));
  }
  return cache;
}
