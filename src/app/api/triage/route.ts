import { buscarEvento, eventosAte, triarEvento } from "@/lib/agents/triage";
import { lerCorpo } from "@/lib/server/http";
import { IsoUtc, TriageRequest } from "@/types/mobility";

export const maxDuration = 60;

/** Lista os candidatos do Nível 2 já detectados no relógio simulado `t`. */
export async function GET(request: Request) {
  const t = IsoUtc.safeParse(new URL(request.url).searchParams.get("t"));
  if (!t.success) {
    return Response.json({ error: "informe t em ISO UTC", issues: t.error.issues }, { status: 400 });
  }
  return Response.json({ events: eventosAte(t.data) });
}

export async function POST(request: Request) {
  const corpo = await lerCorpo(request, TriageRequest);
  if (!corpo.ok) return corpo.response;
  const candidato = buscarEvento(corpo.data.id_evento);
  if (!candidato) return Response.json({ error: "evento não encontrado" }, { status: 404 });
  try {
    return Response.json(await triarEvento(candidato));
  } catch {
    return Response.json({ error: "A IA de triagem não respondeu. Tente de novo em instantes." }, { status: 503 });
  }
}
