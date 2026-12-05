import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// ongeki-scoreは海外IPにCAPTCHAを出すため、東京リージョンで実行する
export const preferredRegion = "hnd1";

// https://ongeki-score.net/user/{id}/rating のHTMLを取得するAPI
export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }
  const url = `https://ongeki-score.net/user/${encodeURIComponent(id)}/rating`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'PongekiWeb/1.0 (+https://twitter.com/Extra_Awes)',
    },
  });
  const html = await res.text();

  // Cloudflareのbot検査で弾かれているか切り分けるための診断情報
  const diag = {
    status: res.status,
    vercelRegion: process.env.VERCEL_REGION ?? null,
    contentType: res.headers.get("content-type"),
    server: res.headers.get("server"),
    cfRay: res.headers.get("cf-ray"),
    cfMitigated: res.headers.get("cf-mitigated"),
    isChallenge: /Just a moment|cf-chl|challenge-platform|Attention Required/i.test(html),
    hasRatingArticle: html.includes('id="rating_platinum"'),
    htmlLength: html.length,
    htmlHead: html.slice(0, 300),
  };
  console.log("[scorelog]", id, JSON.stringify(diag));

  return NextResponse.json({ html, diag }, { status: res.ok ? 200 : 502 });
}