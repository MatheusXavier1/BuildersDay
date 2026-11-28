import { buscarEvento } from "@/lib/agents/triage";
import { decisoesCsv } from "@/lib/decisions-csv";
import { listarDecisoes, salvarDecisao } from "@/lib/server/decisions-store";
import { lerCorpo } from "@/lib/server/http";
import { toIso } from "@/lib/server/time";
import { DecisionRow, OperatorDecisionInput, assertModelosDistintos } from "@/types/mobility";

/** JSON por padrão; `?format=csv` baixa decisoes.csv. */
export async function GET(request: Request) {
  const formato = new URL(request.url).searchParams.get("format");
  const decisions = listarDecisoes();
  if (formato !== "csv") return Response.json({ decisions });
  return new Response(decisoesCsv(decisions), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="decisoes.csv"',
      "cache-control": "no-store",
    },
  });
}

export async function POST(request: Request) {
  const corpo = await lerCorpo(request, OperatorDecisionInput);
  if (!corpo.ok) return corpo.response;
  const { decision, operator, finalMessage, triage } = corpo.data;

  const candidato = buscarEvento(triage.id_evento);
  if (!candidato) return Response.json({ error: "evento não encontrado" }, { status: 404 });
  try {
    assertModelosDistintos(candidato.evento.modelo_detector, triage.triageModel);
  } catch (erro) {
    return Response.json({ error: (erro as Error).message }, { status: 400 });
  }

  // texto que vai ao público: aceitar mantém a sugestão; ajustar usa o texto editado;
  // rejeitar um "avisar" não publica nada; rejeitar um "não avisar" pode trazer o texto do operador.
  let textoFinal: string | null;
  if (decision === "ajustou") textoFinal = finalMessage;
  else if (decision === "aceitou") textoFinal = triage.shouldAlert ? triage.suggestedMessage : null;
  else textoFinal = triage.shouldAlert ? null : finalMessage;

  const linha = DecisionRow.parse({
    id_evento: triage.id_evento,
    avaliado_em: triage.evaluatedAt,
    modelo_triagem: triage.triageModel,
    confianca_triagem: triage.confidence,
    recomendacao: triage.shouldAlert ? "avisar" : "nao_avisar",
    texto_sugerido: triage.suggestedMessage,
    justificativa: triage.rationale,
    decisao_humana: decision,
    operador: operator,
    decidido_em: toIso(Date.now()),
    texto_final: textoFinal || null,
  });
  salvarDecisao(linha);
  return Response.json(linha, { status: 201 });
}
