import { NextResponse } from "next/server";

import { COOKIE_TOKEN } from "@/lib/server/google-calendar";

export async function POST() {
  const resposta = NextResponse.json({ connected: false });
  resposta.cookies.delete(COOKIE_TOKEN);
  return resposta;
}
