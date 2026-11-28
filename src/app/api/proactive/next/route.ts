import { lerCorpo } from "@/lib/server/http";
import { proximoAlerta } from "@/lib/server/timeline";
import { ProactiveRequest } from "@/types/mobility";

/** Para onde pular no relógio simulado. Cálculo determinístico: não gasta chamada ao Gemini. */
export async function POST(request: Request) {
  const corpo = await lerCorpo(request, ProactiveRequest);
  if (!corpo.ok) return corpo.response;
  return Response.json(proximoAlerta(corpo.data));
}
