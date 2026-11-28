import type { z } from "zod";

type Lido<T> = { ok: true; data: T } | { ok: false; response: Response };

/** Lê e valida o corpo JSON. Erro -> 400 com { error, issues }. */
export async function lerCorpo<T extends z.ZodType>(request: Request, schema: T): Promise<Lido<z.infer<T>>> {
  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    return { ok: false, response: Response.json({ error: "JSON inválido", issues: [] }, { status: 400 }) };
  }
  const resultado = schema.safeParse(corpo);
  if (!resultado.success) {
    return {
      ok: false,
      response: Response.json({ error: "Requisição inválida", issues: resultado.error.issues }, { status: 400 }),
    };
  }
  return { ok: true, data: resultado.data };
}
