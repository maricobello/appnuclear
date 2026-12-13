import { NextResponse, type NextRequest } from "next/server";
import { endSession } from "@/lib/auth/session";
import { checkSameOrigin, failureResponse } from "@/lib/security/request";

/** Encerra a sessão: apaga o cookie e revoga o identificador (jti) até a expiração. */
export async function POST(req: NextRequest) {
  // logout forçado por outro site (CSRF de logout) é incômodo, não perigo — mas não há por que aceitar
  const csrf = checkSameOrigin(req);
  if (csrf) return failureResponse(csrf);
  await endSession();
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
