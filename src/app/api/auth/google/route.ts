import { NextResponse, type NextRequest } from "next/server";

import { COOKIE_STATE, ESCOPO, configOAuth } from "@/lib/server/google-calendar";

/** Redireciona para o consentimento do Google. */
export async function GET(request: NextRequest) {
  const config = configOAuth();
  if (!config) return NextResponse.redirect(new URL("/?calendar=unconfigured", request.nextUrl));

  // `state` aleatório: o callback só vale se voltar no mesmo navegador (proteção contra CSRF)
  const state = crypto.randomUUID();
  const destino = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  destino.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: ESCOPO,
    access_type: "online",
    prompt: "consent",
    state,
  }).toString();

  const resposta = NextResponse.redirect(destino);
  resposta.cookies.set(COOKIE_STATE, state, {
    httpOnly: true, secure: config.cookieSeguro, sameSite: "lax", path: "/api/auth/google", maxAge: 600,
  });
  return resposta;
}
