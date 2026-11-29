import { NextRequest, NextResponse } from "next/server";

/**
 * /admin および /api/admin 配下へのBasic認証
 * 環境変数 ADMIN_USER / ADMIN_PASS と照合する
 */
export default function proxy(request: NextRequest) {
  const user = process.env.ADMIN_USER;
  const pass = process.env.ADMIN_PASS;

  if (!user || !pass) {
    return new NextResponse("admin auth is not configured", { status: 503 });
  }

  const unauthorized = () =>
    new NextResponse("Unauthorized", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="pongeki-admin", charset="UTF-8"' },
    });

  const header = request.headers.get("authorization");
  if (!header || !header.startsWith("Basic ")) {
    return unauthorized();
  }

  let decoded = "";
  try {
    decoded = atob(header.slice(6));
  } catch {
    return unauthorized();
  }

  const sep = decoded.indexOf(":");
  if (sep < 0) {
    return unauthorized();
  }
  if (decoded.slice(0, sep) !== user || decoded.slice(sep + 1) !== pass) {
    return unauthorized();
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*"],
};
