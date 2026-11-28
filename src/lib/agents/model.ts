import { google } from "@ai-sdk/google";

/**
 * Modelos dos agentes do produto (somente no servidor).
 * A chave é lida de GOOGLE_GENERATIVE_AI_API_KEY (.env.local).
 */
const nomes = [
  process.env.GEMINI_MODEL || "gemini-flash-lite-latest",
  process.env.GEMINI_FALLBACK_MODEL || "gemini-3.1-flash-lite",
];

/** Em ordem de preferência: o segundo só é usado se o primeiro falhar (ex.: 503). */
export const modelos = [...new Set(nomes)].map((nome) => ({
  model: google(nome),
  id: `google/${nome}`, // identificação registrada nas respostas
}));

export const model = modelos[0].model;
export const modelId = modelos[0].id;

/** Tenta cada modelo em ordem; lança o último erro se todos falharem. */
export async function comReserva<T>(
  contexto: string,
  executar: (escolhido: (typeof modelos)[number]) => Promise<T>,
): Promise<T> {
  let ultimoErro: unknown;
  for (const escolhido of modelos) {
    try {
      return await executar(escolhido);
    } catch (erro) {
      ultimoErro = erro;
      console.error(`[${contexto}] falha em ${escolhido.id}:`, erro instanceof Error ? erro.message : erro);
    }
  }
  throw ultimoErro;
}
