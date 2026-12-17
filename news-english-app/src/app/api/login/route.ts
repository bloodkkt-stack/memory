import { SESSION_COOKIE, authRequired, checkPassword, clientIp, errorResponse, guardOrigin, rateLimit, sessionToken } from "@/lib/server/guard";

export const dynamic = "force-dynamic";

function cookieHeader(value: string, maxAge: number) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export async function POST(req: Request) {
  try {
    guardOrigin(req);
    if (!authRequired()) return Response.json({ ok: true });
    rateLimit(`login:${clientIp(req)}`, 10);
    const body = (await req.json().catch(() => ({}))) as { password?: unknown };
    if (typeof body.password !== "string" || !checkPassword(body.password))
      return Response.json({ error: "비밀번호가 맞지 않습니다." }, { status: 401 });
    return Response.json({ ok: true }, { headers: { "Set-Cookie": cookieHeader(sessionToken(), 60 * 60 * 24 * 90) } });
  } catch (err) {
    return errorResponse("login", err);
  }
}

export function DELETE(req: Request) {
  try {
    guardOrigin(req);
    return Response.json({ ok: true }, { headers: { "Set-Cookie": cookieHeader("", 0) } });
  } catch (err) {
    return errorResponse("logout", err);
  }
}
