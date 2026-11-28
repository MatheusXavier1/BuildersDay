import { agendaDemo } from "@/lib/server/demo-calendar";
import { lerCorpo } from "@/lib/server/http";
import { parseIcs } from "@/lib/server/ics";
import { CalendarParseRequest } from "@/types/mobility";

export async function POST(request: Request) {
  const corpo = await lerCorpo(request, CalendarParseRequest);
  if (!corpo.ok) return corpo.response;
  return Response.json("demo" in corpo.data ? agendaDemo() : parseIcs(corpo.data.ics));
}
