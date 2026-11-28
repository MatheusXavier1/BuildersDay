import { NextResponse, type NextRequest } from "next/server";

import { COOKIE_TOKEN, SessaoExpirada, criarEvento, listarEventos } from "@/lib/server/google-calendar";
import { lerCorpo } from "@/lib/server/http";
import { CalendarCreateRequest } from "@/types/mobility";

const SEM_CACHE = { headers: { "cache-control": "no-store" } };

function expirada(corpo: object, status: number) {
  const resposta = NextResponse.json(corpo, { status, ...SEM_CACHE });
  resposta.cookies.delete(COOKIE_TOKEN);
  return resposta;
}

const falhou = (erro: unknown) =>
  NextResponse.json({ error: erro instanceof Error ? erro.message : "falha no Google Agenda" }, { status: 502 });

export async function GET(request: NextRequest) {
  const token = request.cookies.get(COOKIE_TOKEN)?.value;
  if (!token) return NextResponse.json({ connected: false, items: [], ignored: 0 }, SEM_CACHE);
  try {
    return NextResponse.json({ connected: true, ...(await listarEventos(token)) }, SEM_CACHE);
  } catch (erro) {
    if (erro instanceof SessaoExpirada) return expirada({ connected: false, items: [], ignored: 0 }, 200);
    return falhou(erro);
  }
}

export async function POST(request: NextRequest) {
  const corpo = await lerCorpo(request, CalendarCreateRequest);
  if (!corpo.ok) return corpo.response;
  const token = request.cookies.get(COOKIE_TOKEN)?.value;
  if (!token) return NextResponse.json({ error: "Google Agenda não conectado" }, { status: 401 });
  try {
    return NextResponse.json(await criarEvento(token, corpo.data), { status: 201, ...SEM_CACHE });
  } catch (erro) {
    if (erro instanceof SessaoExpirada) return expirada({ error: "Sessão do Google expirada. Conecte de novo." }, 401);
    return falhou(erro);
  }
}
