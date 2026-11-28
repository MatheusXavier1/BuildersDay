/** Planejado das 494 linhas (src/data/gtfs-catalog.json, gerado por pipeline/build_catalog.py). */
import { readFileSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

import type { StopInfo } from "@/types/mobility";

const Ponto = z.tuple([z.string(), z.number(), z.number()]); // [nome, lat, lon]
const Sentido = z.object({
  destino: z.string(),
  headway_min: z.number().nullable(),
  headway_h: z.array(z.number().nullable()).length(24), // por hora do dia (sábado)
  stops: z.array(z.string()),
});
export type SentidoCatalogo = z.infer<typeof Sentido>;

/** Intervalo planejado (min) na hora "HH:MM" do Rio; null se o GTFS não prevê frequência nessa hora. */
export const intervaloNaHora = (sentido: SentidoCatalogo, hhmm: string) => sentido.headway_h[Number(hhmm.slice(0, 2))];
const Linha = z.object({
  route_id: z.string(),
  short_name: z.string(),
  long_name: z.string(),
  headway_min: z.number().nullable(),
  directions: z.array(Sentido),
});
const Catalogo = z.object({
  version: z.literal(1),
  stops: z.record(z.string(), Ponto),
  lines: z.record(z.string(), Linha),
  shapes: z.record(z.string(), z.tuple([z.string(), z.string()])), // shape_id -> [linha, destino]
});
export type LinhaCatalogo = z.infer<typeof Linha>;

export function lerDados(arquivo: string): unknown {
  return JSON.parse(readFileSync(path.join(process.cwd(), "src", "data", arquivo), "utf8"));
}

let cache: ReturnType<typeof montar> | null = null;

function montar() {
  const dados = Catalogo.parse(lerDados("gtfs-catalog.json"));
  const linhasDoPonto = new Map<string, Set<string>>();
  for (const linha of Object.values(dados.lines)) {
    for (const sentido of linha.directions) {
      for (const stop of sentido.stops) {
        let s = linhasDoPonto.get(stop);
        if (!s) linhasDoPonto.set(stop, (s = new Set()));
        s.add(linha.short_name);
      }
    }
  }
  // "6" e "006" são a mesma linha; só vale quando não há ambiguidade
  const semZeros = new Map<string, string[]>();
  for (const nome of Object.keys(dados.lines)) {
    const chave = nome.replace(/^0+(?=\d)/, "");
    semZeros.set(chave, [...(semZeros.get(chave) ?? []), nome]);
  }
  return { ...dados, linhasDoPonto, semZeros };
}

export const catalogo = () => (cache ??= montar());

export const semAcento = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** "6", " 006 ", "linha 6" -> "006"; "sv006" -> "SV006". null se a linha não está no GTFS. */
export function normalizarLinha(texto: string): string | null {
  const limpo = texto.toUpperCase().replace(/^\s*(LINHA|[ÔO]NIBUS)\s+/u, "").replace(/\s+/g, "");
  if (!limpo) return null;
  const { lines, semZeros } = catalogo();
  if (Object.hasOwn(lines, limpo)) return limpo;
  const candidatas = semZeros.get(limpo.replace(/^0+(?=\d)/, ""));
  return candidatas?.length === 1 ? candidatas[0] : null;
}

/** Normaliza uma lista de linhas; o que não existir na rede é mantido como veio. */
export const normalizarLinhas = (linhas: string[]) => [...new Set(linhas.map((l) => normalizarLinha(l) ?? l))];

/** Linhas citadas em um texto livre ("linha 483", "ônibus 6"), só as que existem no GTFS. */
export function linhasCitadas(texto: string): string[] {
  const achadas = [...texto.matchAll(/(?<!\p{L})(?:linha|[oô]nibus)\s*:?\s+([A-Z]{0,4}\d{1,4}[A-Z]?)(?![\p{L}\d])/giu)]
    .map((m) => normalizarLinha(m[1]))
    .filter((l) => l !== null);
  return [...new Set(achadas)];
}

export const linhaDoCatalogo = (nome: string): LinhaCatalogo | undefined => {
  const n = normalizarLinha(nome);
  return n ? catalogo().lines[n] : undefined;
};

export function ponto(stopId: string): StopInfo | undefined {
  const { stops, linhasDoPonto } = catalogo();
  if (!Object.hasOwn(stops, stopId)) return undefined;
  const [stop_name, lat, lon] = stops[stopId];
  return { stop_id: stopId, stop_name, lat, lon, servicos: [...(linhasDoPonto.get(stopId) ?? [])].sort() };
}

export const nomeDoPonto = (stopId: string): string | undefined => catalogo().stops[stopId]?.[0];

/** Todas as palavras do termo aparecem no texto, cada uma a partir do começo de uma palavra. */
export function contem(texto: string, termo: string): boolean {
  const alvo = ` ${semAcento(texto).replace(/[^a-z0-9]+/g, " ")}`;
  return semAcento(termo).split(/[^a-z0-9]+/).filter(Boolean).every((p) => alvo.includes(` ${p}`));
}

export function buscarPontos(termo: string, linha?: string): StopInfo[] {
  const { stops, lines } = catalogo();
  let ids: string[];
  if (linha) {
    const nome = normalizarLinha(linha);
    ids = nome ? [...new Set(lines[nome].directions.flatMap((d) => d.stops))] : [];
  } else ids = Object.keys(stops);
  const achados = ids.filter((id) => contem(stops[id][0], termo));
  const exato = semAcento(termo).trim();
  achados.sort((a, b) => Number(semAcento(stops[b][0]) === exato) - Number(semAcento(stops[a][0]) === exato));
  return achados.slice(0, 10).map((id) => ponto(id)!);
}

/**
 * "Centro" aparece em nomes pela cidade toda (centros comerciais, culturais...). Para o bairro,
 * vale o letreiro/nome da linha com "Centro" e estes marcos conhecidos da região central.
 */
const MARCOS_DO_CENTRO = ["central", "castelo", "candelaria", "praca xv", "praca tiradentes"];

export interface OpcaoDeRota {
  linha: string;
  nome: string;
  sentido: string;
  descer_em: string;
  pontos_no_trajeto: number | null;
  intervalo_planejado_min: number | null;
  relevancia: number; // 2 = é o destino do sentido; 1 = passa por um ponto com esse nome
}

/** Cruza o destino com letreiros, nomes de linha e pontos das 494 linhas. Uma opção por linha. */
export function opcoesParaDestino(destino: string, origemStopId?: string, hhmm = "10:00"): OpcaoDeRota[] {
  const { stops, lines } = catalogo();
  const centro = semAcento(destino).trim() === "centro";
  const termos = centro ? MARCOS_DO_CENTRO : [destino];
  const casaTermos = (texto: string) => termos.some((t) => contem(texto, t));
  const casaPonto = (id: string) => casaTermos(stops[id][0]);
  // para o Centro, a palavra solta no letreiro engana ("Terminal Centro Olímpico" é em outra região)
  const casaLetreiro = (texto: string) =>
    centro ? semAcento(texto).trim() === "centro" || casaTermos(texto) : casaTermos(texto);

  const saida: OpcaoDeRota[] = [];
  for (const linha of Object.values(lines)) {
    let melhor: OpcaoDeRota | null = null;
    for (const d of linha.directions) {
      const origem = origemStopId ? d.stops.indexOf(origemStopId) : -1;
      if (origemStopId && origem < 0) continue;
      const ehDestino = casaLetreiro(d.destino);
      let alvo = d.stops.findIndex((id, i) => i > origem && casaPonto(id));
      if (ehDestino && alvo < 0) alvo = d.stops.length - 1;
      if (alvo < 0 || alvo <= origem) continue;
      const opcao: OpcaoDeRota = {
        linha: linha.short_name,
        nome: linha.long_name,
        sentido: d.destino,
        descer_em: stops[d.stops[alvo]][0],
        pontos_no_trajeto: origem >= 0 ? alvo - origem : null,
        intervalo_planejado_min: intervaloNaHora(d, hhmm),
        relevancia: ehDestino ? 2 : 1,
      };
      if (!melhor || opcao.relevancia > melhor.relevancia) melhor = opcao;
    }
    if (melhor) saida.push(melhor);
  }
  return saida;
}

const RAIO_VIZINHO_M = 350;
/** "BRS 3,I: Nossa Senhora de Copacabana" -> "nossa senhora de copacabana" */
const nomeBase = (nome: string) => semAcento(nome.replace(/^BRS[^:]*:\s*/i, "").split("::")[0]).trim();

/**
 * O GTFS separa plataformas e lados da via em pontos diferentes. Quando o ponto informado não
 * tem linha direta, procura pontos de mesmo nome ou a até 350 m que tenham.
 */
export function embarquesProximos(destino: string, origemStopId: string) {
  const origem = ponto(origemStopId);
  if (!origem) return [];
  const base = nomeBase(origem.stop_name);
  return Object.entries(catalogo().stops)
    .map(([stop_id, [nome, lat, lon]]) => ({
      stop_id,
      nome,
      distancia_m: Math.round(Math.hypot((lat - origem.lat) * 110540, (lon - origem.lon) * 102500)),
    }))
    // mesmo nome a mais de 1,5 km é outro lugar
    .filter((c) => c.stop_id !== origemStopId &&
      (c.distancia_m <= RAIO_VIZINHO_M || (c.distancia_m <= 1500 && nomeBase(c.nome) === base)))
    .sort((a, b) => a.distancia_m - b.distancia_m)
    .map((c) => ({ ...c, linhas: opcoesParaDestino(destino, c.stop_id).map((o) => o.linha) }))
    .filter((c) => c.linhas.length)
    .slice(0, 3);
}
