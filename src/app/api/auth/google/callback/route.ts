import { NextResponse, type NextRequest } from "next/server";

import { COOKIE_STATE, COOKIE_TOKEN, ESCOPO, configOAuth } from "@/lib/server/google-calendar";

/** Troca o `code` pelo access_token e o guarda em cookie httpOnly de sessão. */
export async function GET(request: NextRequest) {
  const config = configOAuth();
  if (!config) return NextResponse.redirect(new URL("/?calendar=unconfigured", request.nextUrl));

  const voltar = (resultado: "connected" | "error" | "denied") => {
    const resposta = NextResponse.redirect(`${config.appUrl}/?calendar=${resultado}`);
    resposta.cookies.set(COOKIE_STATE, "", { path: "/api/auth/google", maxAge: 0 });
    return resposta;
  };

  const parametros = request.nextUrl.searchParams;
  const esperado = request.cookies.get(COOKIE_STATE)?.value;
  if (!esperado || parametros.get("state") !== esperado) return voltar("error");
  const code = parametros.get("code");
  if (!code) return voltar("denied");

  try {
    const troca = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: "authorization_code",
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const corpo = (await troca.json()) as { access_token?: string; scope?: string; error?: string };
    if (!troca.ok || !corpo.access_token) {
      console.error(`[google-oauth] troca do code falhou: HTTP ${troca.status} ${corpo.error ?? ""}`);
      return voltar("error");
    }
    // no consentimento a pessoa pode desmarcar a permissão da agenda
    if (corpo.scope && !corpo.scope.split(" ").includes(ESCOPO)) return voltar("denied");

    const resposta = voltar("connected");
    // sem maxAge/expires: cookie de sessão, morre ao fechar o navegador
    resposta.cookies.set(COOKIE_TOKEN, corpo.access_token, {
      httpOnly: true, secure: config.cookieSeguro, sameSite: "lax", path: "/",
    });
    return resposta;
  } catch {
    console.error("[google-oauth] não foi possível falar com o Google");
    return voltar("error");
  }
}
