import { accessCookie, validCode } from "@/lib/aferi/access";

/** Link de acesso à demonstração do token: troca o código por um cookie e o tira do endereço. */
export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get("codigo");
  const headers = new Headers({ location: "/token", "cache-control": "no-store", "referrer-policy": "no-referrer" });
  if (code && validCode(code)) headers.set("set-cookie", accessCookie(code));
  return new Response(null, { status: 303, headers });
}
