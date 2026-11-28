import { getBundle } from "./bundle";

export interface Sentido {
  linha: string;
  destino: string; // letreiro (trip_headsign)
  pontos: Map<string, { stop_id: string; stop_name: string; ordem: number }>;
}

let cache: Sentido[] | null = null;

/** Ordem dos pontos de cada linha/sentido, reconstruída das previsões do replay. */
export function sentidos(): Sentido[] {
  if (cache) return cache;
  const mapa = new Map<string, Sentido>();
  for (const scenario of getBundle().scenarios) {
    for (const frame of scenario.frames) {
      for (const veiculo of frame.vehicles) {
        for (const p of veiculo.proximos) {
          const chave = `${p.servico}|${p.destino}`;
          let s = mapa.get(chave);
          if (!s) mapa.set(chave, (s = { linha: p.servico, destino: p.destino, pontos: new Map() }));
          s.pontos.set(p.stop_id, { stop_id: p.stop_id, stop_name: p.stop_name, ordem: p.stop_sequence });
        }
      }
    }
  }
  return (cache = [...mapa.values()]);
}
