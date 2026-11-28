import { linhaDoTempo } from "@/lib/server/timeline";

/** Janela do replay e marcos de Nível 2. `?linhas=483,006` acrescenta os eventos dessas linhas. */
export async function GET(request: Request) {
  const linhas = (new URL(request.url).searchParams.get("linhas") ?? "").split(",").filter(Boolean).slice(0, 20);
  return Response.json(linhaDoTempo(linhas));
}
