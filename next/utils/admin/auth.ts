import crypto from "crypto";

/**
 * /api/admin/* ルート用のBasic認証チェック（proxy.tsに加えた多重防御）
 * 認証OKなら null、NGなら返すべき Response を返す
 */
export function checkAdminAuth(request: Request): Response | null {
  const user = process.env.ADMIN_USER;
  const pass = process.env.ADMIN_PASS;
  if (!user || !pass) {
    return new Response(JSON.stringify({ error: "admin auth is not configured" }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  }

  const header = request.headers.get("authorization") ?? "";
  const expected = "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");

  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (ok) return null;

  return new Response("Unauthorized", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="pongeki-admin", charset="UTF-8"' },
  });
}
