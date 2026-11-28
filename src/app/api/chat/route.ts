import { conversar } from "@/lib/agents/chat";
import { lerCorpo } from "@/lib/server/http";
import { ChatRequest } from "@/types/mobility";

export const maxDuration = 60;

export async function POST(request: Request) {
  const corpo = await lerCorpo(request, ChatRequest);
  if (!corpo.ok) return corpo.response;
  return Response.json(await conversar(corpo.data));
}
