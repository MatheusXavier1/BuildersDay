import { NextResponse, type NextRequest } from "next/server";

import { conversar } from "@/lib/agents/chat";
import { COOKIE_TOKEN } from "@/lib/server/google-calendar";
import { lerCorpo } from "@/lib/server/http";
import { ChatRequest } from "@/types/mobility";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const corpo = await lerCorpo(request, ChatRequest);
  if (!corpo.ok) return corpo.response;
  // o token vem só do cookie da própria requisição: nunca vai no corpo nem para o modelo
  const googleToken = request.cookies.get(COOKIE_TOKEN)?.value;
  const { sessaoGoogleExpirada, ...resposta } = await conversar(corpo.data, { googleToken });
  const saida = NextResponse.json(resposta);
  if (sessaoGoogleExpirada) saida.cookies.delete(COOKIE_TOKEN);
  return saida;
}
