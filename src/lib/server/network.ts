/** Retrato compacto da rede no horário do replay (src/data/replay-network.json). */
import { z } from "zod";

import { DetectedEvent, type ReplayFrame, type VehicleState } from "@/types/mobility";

import { lerDados, nomeDoPonto } from "./catalog";
import { toIso } from "./time";

// [id_veiculo, linha, shape_id|"", lat, lon, idade_s, índice do 1º ponto à frente, segundos até cada ponto]
const Veiculo = z.tuple([
  z.string(), z.string(), z.string(), z.number(), z.number(), z.number(), z.number(), z.array(z.number()),
]);
const Rede = z.object({
  version: z.literal(1),
  fonte: z.string(),
  inicio: z.string(),
  fim: z.string(),
  modelo_previsao: z.string(),
  linhas: z.array(z.string()),
  extra_stops: z.record(z.string(), z.tuple([z.string(), z.number(), z.number()])),
  shapes: z.record(z.string(), z.object({ destino: z.string(), stops: z.array(z.string()), seq: z.array(z.number()) })),
  frames: z.array(z.object({ t: z.string(), v: z.array(Veiculo) })),
  events: z.array(DetectedEvent),
});

let cache: z.infer<typeof Rede> | null = null;
export const rede = () => (cache ??= Rede.parse(lerDados("replay-network.json")));

const expandidos = new Map<string, VehicleState[]>();

/** Veículos de uma linha em um frame do retrato, no mesmo formato do replay detalhado. */
export function veiculosDaRede(frameT: string, linha: string): VehicleState[] {
  const chave = `${frameT}|${linha}`;
  let lista = expandidos.get(chave);
  if (lista) return lista;
  const dados = rede();
  const base = Date.parse(frameT);
  lista = (dados.frames.find((f) => f.t === frameT)?.v ?? [])
    .filter((v) => v[1] === linha)
    .map(([id, servico, shapeId, lat, lon, idade, primeiro, segundos]) => {
      const shape = shapeId ? dados.shapes[shapeId] : undefined;
      return {
        id_veiculo: id,
        servico,
        shape_id: shapeId || null,
        destino: shape?.destino ?? null,
        lat,
        lon,
        visto_em: toIso(base - idade * 1000),
        fora_do_tracado: false,
        proximos: segundos.map((s, i) => {
          const stopId = shape!.stops[primeiro + i];
          return {
            feita_em: frameT,
            id_veiculo: id,
            servico,
            destino: shape!.destino,
            stop_id: stopId,
            stop_name: nomeDoPonto(stopId) ?? dados.extra_stops[stopId]?.[0] ?? stopId,
            stop_sequence: shape!.seq[primeiro + i],
            chegada_prevista: toIso(base + s * 1000),
            minutos: Math.round(s / 6) / 10,
            metodo: dados.modelo_previsao,
          };
        }),
      };
    });
  expandidos.set(chave, lista);
  return lista;
}

/** Frames do retrato no formato usado para localizar o instante (os veículos são expandidos sob demanda). */
export const framesDaRede = (): Pick<ReplayFrame, "t">[] => rede().frames;
