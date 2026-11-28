import { generateObject } from "ai";

import { getBundle } from "@/lib/server/bundle";
import { nomeDoPonto } from "@/lib/server/catalog";
import { alinhar, deslocar, frameEm } from "@/lib/server/eta";
import { minutosEntre, noRio, toIso } from "@/lib/server/time";
import {
  TriageLLMOutput,
  assertModelosDistintos,
  type DetectedEvent,
  type ReplayScenario,
  type TriageResponse,
} from "@/types/mobility";

import { comReserva } from "./model";

const MAX_MENSAGEM = 200;
const TEMPO_LIMITE_MS = 15_000; // por modelo; são no máximo dois
/** Defeito já visto no modelo leve: letras acentuadas trocadas por dígitos. */
const CORROMPIDO = /\p{L}\d\p{L}/u;

const INSTRUCOES = [
  "Você é o agente de triagem de alertas de ônibus do Rio de Janeiro (Nível 3).",
  "Um detector por regras, que não é você, gerou o evento abaixo. Ele é um CANDIDATO, não um fato confirmado.",
  "Avalie se vale avisar o PÚBLICO. Um operador humano vai aceitar, rejeitar ou ajustar a sua recomendação.",
  "Considere: a confiança do detector, se o evento muda a espera do passageiro, se há outros ônibus a caminho e se pode ser erro de GPS ou falta de dado.",
  "Pese os dois erros: avisar à toa tira a confiança no serviço; calar deixa a pessoa esperando no ponto errado ou sem saber de uma espera longa.",
  "Tende a AVISAR quando a evidência é forte e o passageiro sente: desvio contínuo por vários minutos e a centenas de metros ou mais do trajeto (pontos podem não ser atendidos), mesmo com um só veículo; intervalo muito acima do normal sem previsão de ônibus em breve no ponto; atraso grande sem outro ônibus próximo como alternativa.",
  "Tende a NÃO AVISAR quando há outro ônibus chegando em poucos minutos no ponto, no comboio isolado, no desvio curto ou com poucos registros (pode ser erro de GPS), ou quando a evidência é fraca.",
  "Falta de passagem observada não prova que o ônibus não passou. Lista de chegadas vazia em evento sem ponto significa dado não informado, não ausência de ônibus.",
  "Use somente os fatos enviados. Não invente horário, causa, ponto ou previsão.",
  "Não afirme consequências que os fatos não mostram: só fale em mais espera se houver intervalo ou atraso medido; em desvio, diga que alguns pontos podem não ser atendidos. A quantidade de ônibus da linha, sozinha, não prova impacto.",
  "shouldAlert: true para avisar. confidence (0 a 1): sua confiança nessa recomendação.",
  `suggestedMessage: se shouldAlert, aviso ao passageiro em pt-BR com até ${MAX_MENSAGEM} caracteres, tratando o problema como possibilidade e sem códigos de veículo; senão, null.`,
  "rationale: 1 a 2 frases em pt-BR para o operador, citando os números usados.",
].join("\n");

export interface Candidato {
  evento: DetectedEvent;
  cenario: ReplayScenario;
}

export function buscarEvento(id: string): Candidato | null {
  for (const cenario of getBundle().scenarios) {
    const evento = cenario.events.find((e) => e.id_evento === id);
    if (evento) return { evento, cenario };
  }
  return null;
}

/** Candidatos já detectados no relógio simulado (nunca do futuro), do mais recente ao mais antigo. */
export function eventosAte(simulatedTime: string): DetectedEvent[] {
  return getBundle()
    .scenarios.flatMap((cenario) => {
      const { noCenario, deslocamentoMs } = alinhar(cenario, simulatedTime);
      return cenario.events
        .filter((e) => e.detectado_em <= noCenario)
        .map((e) => ({ ...e, detectado_em: deslocar(e.detectado_em, deslocamentoMs) }));
    })
    .sort((a, b) => b.detectado_em.localeCompare(a.detectado_em));
}

/** Fatos disponíveis no instante da detecção: nada posterior entra no pedido ao modelo. */
function fatos({ evento, cenario }: Candidato): string {
  const veiculos = frameEm(cenario, evento.detectado_em)?.vehicles ?? [];
  const chegadas = veiculos
    .flatMap((v) => v.proximos.filter((p) => p.stop_id === evento.stop_id))
    .filter((p) => p.chegada_prevista > evento.detectado_em)
    .sort((a, b) => a.chegada_prevista.localeCompare(b.chegada_prevista))
    .slice(0, 3);
  return JSON.stringify({
    evento: {
      tipo: evento.tipo,
      linha: evento.servico,
      detectado_as: noRio(evento.detectado_em).hhmm,
      ponto: evento.stop_id ? (nomeDoPonto(evento.stop_id) ?? null) : null,
      descricao: evento.descricao,
      evidencia: evento.evidencia,
      confianca_do_detector: evento.confianca,
    },
    situacao_da_linha_na_deteccao: {
      onibus_com_sinal: veiculos.length,
      onibus_com_previsao: veiculos.filter((v) => v.proximos.length).length,
      proximas_chegadas_no_ponto_do_evento: chegadas.map((p) => ({
        destino: p.destino,
        em_minutos: Math.round(minutosEntre(evento.detectado_em, p.chegada_prevista)),
        horario: noRio(p.chegada_prevista).hhmm,
      })),
    },
    horarios: "hora do Rio",
  });
}

// evita gastar cota reavaliando o mesmo evento
const cache = new Map<string, TriageResponse>();

/**
 * Triagem pelo Gemini. Lança erro se os modelos falharem: aqui não há recomendação
 * automática de reserva, para decisoes.csv nunca atribuir a uma IA o que ela não avaliou.
 */
export async function triarEvento(candidato: Candidato): Promise<TriageResponse> {
  const { evento } = candidato;
  const salvo = cache.get(evento.id_evento);
  if (salvo) return salvo;

  const resposta = await comReserva("triage", async ({ model, id }): Promise<TriageResponse> => {
    assertModelosDistintos(evento.modelo_detector, id); // quem tria não é quem detectou
    const { object } = await generateObject({
      model,
      schema: TriageLLMOutput,
      instructions: INSTRUCOES,
      prompt: fatos(candidato),
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
    const mensagem = object.shouldAlert ? (object.suggestedMessage?.trim() ?? "") : null;
    if (object.shouldAlert && !mensagem) throw new Error("recomendou avisar sem texto");
    if (CORROMPIDO.test(`${mensagem ?? ""} ${object.rationale}`)) throw new Error("texto corrompido");
    return {
      id_evento: evento.id_evento,
      shouldAlert: object.shouldAlert,
      confidence: object.confidence,
      suggestedMessage:
        mensagem && mensagem.length > MAX_MENSAGEM
          ? `${mensagem.slice(0, MAX_MENSAGEM - 1).trimEnd()}…`
          : mensagem,
      rationale: object.rationale.trim(),
      evaluatedAt: toIso(Date.now()),
      detectorModel: evento.modelo_detector,
      triageModel: id,
    };
  });
  cache.set(evento.id_evento, resposta);
  return resposta;
}
