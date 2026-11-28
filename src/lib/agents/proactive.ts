import { generateObject } from "ai";

import { getBundle } from "@/lib/server/bundle";
import { nomeDoPonto } from "@/lib/server/catalog";
import { candidatoDeAviso, type Candidato } from "@/lib/server/routine";
import { minutosEntre, noRio } from "@/lib/server/time";
import {
  ProactiveLLMOutput,
  assertModelosDistintos,
  type ProactiveRequest,
  type ProactiveResponse,
} from "@/types/mobility";

import { comReserva } from "./model";

const MAX_ALERTA = 280;
const TEMPO_LIMITE_MS = 15_000; // por modelo; são no máximo dois

const INSTRUCOES = [
  "Você é o agente de triagem de um assistente de mobilidade do Rio de Janeiro.",
  "Outro sistema, baseado em regras, calculou as previsões e detectou os eventos. Sua tarefa é decidir se vale interromper a pessoa agora.",
  "Use somente os fatos enviados. Não invente horário, linha, ponto ou evento.",
  "A pessoa pediu para ser avisada da hora de sair. O sistema só chama você quando faltam de 0 a 15 minutos para isso e ela ainda não foi avisada: esse é o momento do aviso.",
  "Por padrão, notifique (shouldNotify true). Só deixe de notificar se os fatos mostrarem que o aviso seria enganoso ou inútil, por exemplo um horário incoerente.",
  "Eventos são candidatos, não confirmados. Eles não são motivo para silenciar o aviso: se afetarem este embarque, mencione-os como possibilidade; evento de confiança baixa ou de outro trecho pode ser omitido.",
  "Se notificar, escreva alertMessage em pt-BR, texto simples, até 280 caracteres, dizendo até que horas sair (sair_de_casa_as) e em quantos minutos, a linha, o horário previsto no ponto e o evento relevante, se houver.",
  "Não atribua causas que não estejam nos fatos. Escreva com acentuação correta do português.",
  "confidence (0 a 1) é a sua confiança na decisão. Se não notificar, alertMessage é null.",
].join("\n");

/** Defeito já visto no modelo leve: letras acentuadas trocadas por dígitos ("sa1da"). */
const CORROMPIDO = /\p{L}\d\p{L}/u;

const cortar = (s: string) => (s.length <= MAX_ALERTA ? s : `${s.slice(0, MAX_ALERTA - 1).trimEnd()}…`);

/** Os fatos já formatados na hora do Rio, para o modelo não precisar converter nada. */
function fatos({ item, evidence }: Candidato, simulatedTime: string): string {
  const [escolhido, ...seguintes] = evidence.etas;
  const eta = (e: typeof escolhido) => ({
    linha: e.servico, destino: e.destino, chega_as: noRio(e.chegada_prevista).hhmm,
    em_minutos: Math.floor(minutosEntre(simulatedTime, e.chegada_prevista)),
  });
  return JSON.stringify({
    agora: noRio(simulatedTime).hhmm,
    compromisso:
      item.timeType === "sair"
        ? { titulo: item.title, hora_em_que_a_pessoa_pretende_sair: item.targetTime }
        : { titulo: item.title, hora_de_chegar: item.targetTime },
    ponto: nomeDoPonto(evidence.stop_id) ?? item.originLabel,
    sair_de_casa_as: noRio(evidence.leaveBy).hhmm,
    // arredonda para baixo, como a hora HH:MM, para o texto não se contradizer
    minutos_ate_sair: Math.floor(evidence.minutesUntilLeave),
    folga_casa_ao_ponto_min: item.bufferMinutes,
    onibus_escolhido: eta(escolhido),
    onibus_seguintes: seguintes.map(eta),
    eventos_candidatos: evidence.events.map((e) => ({
      tipo: e.tipo, linha: e.servico, detectado_as: noRio(e.detectado_em).hhmm,
      descricao: e.descricao, confianca: e.confianca,
    })),
  });
}

/** Alerta de reserva quando o modelo falha: só os fatos calculados, sem LLM. */
function alertaSemModelo({ item, evidence }: Candidato): string {
  const [e] = evidence.etas;
  const sair = Math.floor(evidence.minutesUntilLeave);
  return cortar(
    `${sair <= 0 ? "Saia agora" : `Saia em ${sair} min, até ${noRio(evidence.leaveBy).hhmm},`} para ${item.title}: linha ${e.servico} ` +
      `prevista às ${noRio(e.chegada_prevista).hhmm} no ponto ${e.stop_name}.`,
  );
}

/** Sem GPS não há o que triar: texto fixo, dizendo claramente que é o planejado. */
function alertaProgramado({ item, evidence }: Candidato): string {
  const p = evidence.programado!;
  const sair = Math.floor(evidence.minutesUntilLeave);
  return cortar(
    `Programado (sem GPS da linha ${p.linha} agora): ${sair <= 0 ? "saia agora" : `saia em ${sair} min, até ${noRio(evidence.leaveBy).hhmm},`} ` +
      `para ${item.title}. Intervalo planejado: ${p.headway_min} min. Não é previsão em tempo real.`,
  );
}

/**
 * Modo proativo (Nível 3): 1) fatos determinísticos, 2) filtro sem LLM, 3) triagem pelo Gemini.
 */
export async function triarAviso(request: ProactiveRequest): Promise<ProactiveResponse> {
  const resposta = await decidir(request);
  return { ...resposta, detectorModel: getBundle().modelo_detector, triageModel: resposta.modelUsed };
}

type Decisao = Omit<ProactiveResponse, "detectorModel" | "triageModel">;

async function decidir(request: ProactiveRequest): Promise<Decisao> {
  const candidato = candidatoDeAviso(request.routine, request.simulatedTime, request.notifiedKeys);
  if (!candidato) {
    return {
      shouldNotify: false, alertMessage: null, confidence: 0,
      modelUsed: "nenhum", evidence: null, eventKey: null,
    };
  }
  const { evidence, eventKey } = candidato;
  if (evidence.programado) {
    return {
      shouldNotify: true, alertMessage: alertaProgramado(candidato), confidence: 0.4,
      modelUsed: "nenhum", evidence, eventKey,
    };
  }
  try {
    const { object, modelUsed } = await comReserva("proactive", async ({ model, id }) => {
      // quem tria não é quem detectou
      assertModelosDistintos(getBundle().modelo_detector, id);
      const resultado = await generateObject({
        model,
        schema: ProactiveLLMOutput,
        instructions: INSTRUCOES,
        prompt: fatos(candidato, request.simulatedTime),
        maxRetries: 1,
        abortSignal: AbortSignal.timeout(TEMPO_LIMITE_MS),
      });
      if (CORROMPIDO.test(resultado.object.alertMessage ?? "")) throw new Error("texto corrompido");
      return { object: resultado.object, modelUsed: id };
    });
    const texto = object.alertMessage?.trim();
    return {
      shouldNotify: object.shouldNotify,
      alertMessage: object.shouldNotify ? cortar(texto || alertaSemModelo(candidato)) : null,
      confidence: object.confidence,
      modelUsed,
      evidence,
      eventKey,
    };
  } catch {
    // a demo não trava: avisa com texto determinístico e deixa claro que não houve LLM
    return {
      shouldNotify: true, alertMessage: alertaSemModelo(candidato), confidence: 0.5,
      modelUsed: "nenhum", evidence, eventKey,
    };
  }
}
