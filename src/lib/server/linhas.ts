import { readFileSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

const Itinerarios = z.record(
  z.string(),
  z.array(z.object({ destino: z.string(), pontos: z.array(z.string()) })),
);

let cache: z.infer<typeof Itinerarios> | null = null;

/** Itinerário planejado (GTFS da SMTR) de uma linha; undefined se a linha não existe. */
export function itinerarioPlanejado(linha: string) {
  if (!cache) {
    const arquivo = path.join(process.cwd(), "src", "data", "linhas-gtfs.json");
    cache = Itinerarios.parse(JSON.parse(readFileSync(arquivo, "utf8")));
  }
  return Object.hasOwn(cache, linha) ? cache[linha] : undefined;
}
