import { NextResponse, type NextRequest } from "next/server";

import { COOKIE_TOKEN, configOAuth } from "@/lib/server/google-calendar";

/** `connected` = há cookie. A validade do token é conferida ao ler os eventos. */
export async function GET(request: NextRequest) {
  return NextResponse.json(
    { connected: request.cookies.has(COOKIE_TOKEN), configured: configOAuth() !== null },
    { headers: { "cache-control": "no-store" } },
  );
}
