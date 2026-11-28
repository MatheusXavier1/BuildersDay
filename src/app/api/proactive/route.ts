import { triarAviso } from "@/lib/agents/proactive";
import { lerCorpo } from "@/lib/server/http";
import { ProactiveRequest } from "@/types/mobility";

export const maxDuration = 60;

export async function POST(request: Request) {
  const corpo = await lerCorpo(request, ProactiveRequest);
  if (!corpo.ok) return corpo.response;
  return Response.json(await triarAviso(corpo.data));
}
