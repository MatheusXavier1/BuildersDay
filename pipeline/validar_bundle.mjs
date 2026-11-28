// Valida o replay-bundle.json com o schema Zod do projeto (Node >= 24 lê o .ts direto).
import { readFileSync } from "node:fs";
import { ReplayBundle } from "../src/types/mobility.ts";

const bundle = ReplayBundle.parse(
  JSON.parse(readFileSync(new URL("../src/data/replay-bundle.json", import.meta.url), "utf8")),
);

let vazamentos = 0;
for (const cenario of bundle.scenarios) {
  for (const frame of cenario.frames) {
    for (const v of frame.vehicles) if (!(v.visto_em < frame.t)) vazamentos++;
  }
}
if (vazamentos) throw new Error(`${vazamentos} registros com visto_em >= t`);
console.log("Zod OK: ReplayBundle v2 válido, nenhum visto_em >= t");
