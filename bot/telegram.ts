/**
 * Bot Telegram (Railway), cliente das mesmas rotas da web.
 *   TELEGRAM_BOT_TOKEN=... API_BASE_URL=https://seu-app.vercel.app npm run bot
 * Estado só em memória: se o processo reiniciar, as sessões se perdem.
 * O relógio simulado só anda com /avancar.
 */
import { Bot, type Context } from "grammy";

import {
  CalendarParseResponse,
  ChatResponse,
  ProactiveResponse,
  Routine,
  type CalendarParseRequest,
  type ChatMessage,
  type ChatRequest,
  type ProactiveRequest,
  type UserProfile,
} from "../src/types/mobility.ts";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? "";
const API = (process.env.API_BASE_URL ?? "").replace(/\/+$/, "");
// só para testes locais com um Telegram simulado; em produção use o padrão
const TELEGRAM_API = process.env.TELEGRAM_API_ROOT ?? "https://api.telegram.org";
if (!TOKEN || !API) {
  console.error("Defina TELEGRAM_BOT_TOKEN e API_BASE_URL.");
  process.exit(1);
}

const INICIO_SIMULADO = "2026-01-03T13:15:00Z"; // 10h15 no Rio, sábado do replay
const FIM_SIMULADO = "2026-01-03T14:10:00Z"; // 11h10: fim dos dados
const PASSO_MIN = 5;
const MAX_ICS_BYTES = 500_000;

interface Sessao {
  messages: ChatMessage[];
  routine: Routine;
  profile: UserProfile;
  simulatedTime: string;
  notifiedKeys: string[];
}

const sessoes = new Map<number, Sessao>();

const novaSessao = (): Sessao => ({
  messages: [], routine: [], profile: { homeAddress: null, places: [] },
  simulatedTime: INICIO_SIMULADO, notifiedKeys: [],
});

function sessaoDe(chatId: number): Sessao {
  let s = sessoes.get(chatId);
  if (!s) sessoes.set(chatId, (s = novaSessao()));
  return s;
}

const horaNoRio = (t: string) => new Date(Date.parse(t) - 3 * 3600 * 1000).toISOString().slice(11, 16);

function lembrar(s: Sessao, ...mensagens: ChatMessage[]) {
  s.messages = [...s.messages, ...mensagens].slice(-30);
}

async function api(rota: string, corpo: object): Promise<unknown> {
  const r = await fetch(`${API}${rota}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(65_000),
  });
  if (!r.ok) throw new Error(`API ${rota}: HTTP ${r.status}`);
  return r.json();
}

/** O Telegram aceita até 4096 caracteres por mensagem: quebra em linhas inteiras. */
function dividir(texto: string, limite = 4000): string[] {
  const partes: string[] = [];
  let resto = texto;
  while (resto.length > limite) {
    const corte = resto.lastIndexOf("\n", limite);
    const fim = corte > 0 ? corte : limite;
    partes.push(resto.slice(0, fim));
    resto = resto.slice(fim).replace(/^\n/, "");
  }
  return [...partes, resto];
}

function descreverRotina(rotina: Routine): string {
  if (!rotina.length) return "Sua rotina está vazia. Use /agenda, envie um .ics ou me conte um compromisso.";
  const origem = { google_calendar: "Google Agenda", fixed_chat: "Rotina fixa", adhoc_chat: "Avulso" };
  const dias = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  return [...rotina]
    .sort((a, b) => a.targetTime.localeCompare(b.targetTime))
    .map((r) => {
      const quando = r.date ?? (r.daysOfWeek.length === 7 ? "todo dia" : r.daysOfWeek.map((d) => dias[d]).join(", "));
      return `• ${r.targetTime} ${r.title}\n  ${origem[r.source]} · ${quando}\n  ` +
        `${r.originLabel ? `ponto ${r.originLabel}` : "falta o ponto de embarque"}` +
        `${r.preferredLines.length ? ` · linha ${r.preferredLines.join(", ")}` : ""}`;
    })
    .join("\n");
}

async function importarAgenda(ctx: Context & { chat: { id: number } }, corpo: CalendarParseRequest) {
  const { items, ignored } = CalendarParseResponse.parse(await api("/api/calendar/parse", corpo));
  const s = sessaoDe(ctx.chat.id);
  const novos = new Set(items.map((i) => i.id));
  s.routine = Routine.parse([...s.routine.filter((r) => !novos.has(r.id)), ...items]);
  await ctx.reply(
    `${items.length} compromisso(s) importado(s)` +
      `${ignored ? `, ${ignored} ignorado(s) (dia inteiro ou inválido)` : ""}.\n\n` +
      `${descreverRotina(s.routine)}\n\nUse /avancar para andar o relógio e receber os avisos.`,
  );
}

const bot = new Bot(TOKEN, { client: { apiRoot: TELEGRAM_API } });

const BOAS_VINDAS =
  "Oi! Eu sou o Bora Lá, seu copiloto de ônibus no Rio. Para te avisar a hora de sair, quero conhecer " +
  "sua rotina: onde você mora, aonde costuma ir de transporte público e os horários de ida e de volta.\n\n" +
  "Conte só o que quiser (o endereço não precisa de número). Suas mensagens são processadas pelo Google Gemini, " +
  "e a rotina fica só na memória desta conversa com o bot.\n\nPara começar: em que rua e bairro você mora?";

bot.command("start", async (ctx) => {
  const s = novaSessao();
  // entra no histórico para o agente saber o que foi perguntado
  lembrar(s, { role: "assistant", content: BOAS_VINDAS });
  sessoes.set(ctx.chat.id, s);
  await ctx.reply(BOAS_VINDAS);
  await ctx.reply(
    `Isto é uma demonstração com GPS gravado (10h00 às 11h10). Relógio simulado: ${horaNoRio(INICIO_SIMULADO)}.\n\n` +
      "/agenda conecta a agenda de exemplo\n/avancar anda 5 min e checa se é hora de sair\n" +
      "/rotina mostra sua rotina\n/reset começa de novo",
  );
});

bot.command("reset", async (ctx) => {
  sessoes.set(ctx.chat.id, novaSessao());
  await ctx.reply(`Zerei a conversa e a rotina. Relógio simulado: ${horaNoRio(INICIO_SIMULADO)}.`);
});

bot.command("rotina", async (ctx) => {
  const s = sessaoDe(ctx.chat.id);
  await ctx.reply(`🕒 ${horaNoRio(s.simulatedTime)} (simulado)\n\n${descreverRotina(s.routine)}`);
});

bot.command("agenda", (ctx) => importarAgenda(ctx, { demo: true }));

bot.command("avancar", async (ctx) => {
  const s = sessaoDe(ctx.chat.id);
  if (s.simulatedTime >= FIM_SIMULADO) {
    await ctx.reply("Os dados do replay terminam às 11:10. Use /reset para começar de novo.");
    return;
  }
  const proximo = Date.parse(s.simulatedTime) + PASSO_MIN * 60_000;
  s.simulatedTime = new Date(Math.min(proximo, Date.parse(FIM_SIMULADO))).toISOString().replace(".000Z", "Z");
  const hora = horaNoRio(s.simulatedTime);
  if (!s.routine.length) {
    await ctx.reply(`🕒 ${hora}. Sua rotina está vazia: use /agenda ou me conte um compromisso.`);
    return;
  }
  const pedido: ProactiveRequest = {
    simulatedTime: s.simulatedTime, routine: s.routine, notifiedKeys: s.notifiedKeys,
  };
  const r = ProactiveResponse.parse(await api("/api/proactive", pedido));
  if (!r.shouldNotify || !r.alertMessage) {
    await ctx.reply(`🕒 ${hora}. Nada para avisar agora.`);
    return;
  }
  // só conta como avisado o que foi enviado: se o modelo adiou, a rota é consultada de novo
  if (r.eventKey) s.notifiedKeys.push(r.eventKey);
  lembrar(s, { role: "assistant", content: r.alertMessage });
  const modelo = r.triageModel === "nenhum" ? "texto automático, sem IA" : r.triageModel;
  await ctx.reply(
    `🔔 ${r.alertMessage}\n\n🕒 ${hora} · confiança ${Math.round(r.confidence * 100)}%\n` +
      `Detector: ${r.detectorModel} · Triagem: ${modelo}`,
  );
});

bot.on("message:document", async (ctx) => {
  const documento = ctx.message.document;
  if (!documento.file_name?.toLowerCase().endsWith(".ics")) {
    await ctx.reply("Me manda um arquivo .ics.");
    return;
  }
  if ((documento.file_size ?? 0) > MAX_ICS_BYTES) {
    await ctx.reply("Arquivo grande demais (máximo 500 KB).");
    return;
  }
  const { file_path } = await ctx.getFile();
  // a URL contém o token: nunca registrar
  const r = await fetch(`${TELEGRAM_API}/file/bot${TOKEN}/${file_path}`, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`download do arquivo: HTTP ${r.status}`);
  await importarAgenda(ctx, { ics: await r.text() });
});

bot.on("message:text", async (ctx) => {
  const texto = ctx.message.text.trim();
  if (texto.startsWith("/")) {
    await ctx.reply("Não conheço esse comando. Use /start para ver a lista.");
    return;
  }
  const s = sessaoDe(ctx.chat.id);
  const pergunta: ChatMessage = { role: "user", content: texto };
  const pedido: ChatRequest = {
    messages: [...s.messages, pergunta].slice(-30),
    simulatedTime: s.simulatedTime, routine: s.routine, profile: s.profile, channel: "telegram",
  };
  await ctx.replyWithChatAction("typing");
  const resposta = ChatResponse.parse(await api("/api/chat", pedido));
  s.routine = resposta.updatedRoutine;
  s.profile = resposta.updatedProfile;
  lembrar(s, pergunta, { role: "assistant", content: resposta.reply });
  for (const parte of dividir(resposta.reply)) await ctx.reply(parte);
});

bot.catch(async ({ ctx, error }) => {
  // só a mensagem: erros de rede podem carregar a URL com o token
  const mensagem = error instanceof Error ? error.message : String(error);
  console.error("[bot] falha ao responder:", mensagem.replaceAll(TOKEN, "<token>"));
  await ctx.reply("Tive um problema para responder agora. Tenta de novo em instantes.").catch(() => {});
});

for (const sinal of ["SIGINT", "SIGTERM"] as const) process.once(sinal, () => void bot.stop());

bot
  .start({ onStart: () => console.log(`Bot no ar. API: ${API}`) })
  .catch((erro) => {
    console.error("[bot] não iniciou:", String(erro?.message ?? erro).replaceAll(TOKEN, "<token>"));
    process.exit(1);
  });
