import * as cheerio from "cheerio";

/**
 * 楽曲名「Singularity」の重複対策用
 * batch/src/libs/var.ts の SINGULARITY_ORDER_CHARTCONST と同期させること
 */
const SINGULARITY_ARCAEA = "Singularity - ETIA.「Arcaea」";
const SINGULARITY_MJ = "Singularity - SEGA SOUND STAFF「セガNET麻雀 MJ」";
const SINGULARITY_TECHNOPLANET = "Singularity - technoplanet";
const SINGULARITY_ORDER_CHARTCONST = [
  SINGULARITY_TECHNOPLANET,
  SINGULARITY_TECHNOPLANET,
  SINGULARITY_TECHNOPLANET,
  SINGULARITY_TECHNOPLANET,
  SINGULARITY_ARCAEA,
  SINGULARITY_ARCAEA,
  SINGULARITY_ARCAEA,
  SINGULARITY_ARCAEA,
  SINGULARITY_MJ,
  SINGULARITY_MJ,
  SINGULARITY_MJ,
  SINGULARITY_MJ,
];

export type ExternalChartConst = {
  title: string;
  diff: string;
  level: string;
  chartConst: number;
};

/**
 * ongeki-score.net の楽曲一覧から譜面定数情報を取得する
 * （batch/src/jobs/fetch.ts getChartConstList と同じ解析ロジック）
 */
export async function fetchExternalChartConstList(): Promise<{
  list: ExternalChartConst[];
  warnings: string[];
}> {
  const warnings: string[] = [];
  const url = "https://ongeki-score.net/music";
  const res = await fetch(url, {
    headers: {
      "User-Agent": "PongekiWeb/1.0 (+https://twitter.com/Extra_Awes)",
    },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`ongeki-score.net の取得に失敗しました (HTTP ${res.status})`);
  }
  const html = await res.text();
  const $ = cheerio.load(html);

  const list: ExternalChartConst[] = [];
  $("table tbody tr").each((_, row) => {
    const tds = $(row).find("td");
    const title = tds.eq(0).find("span.sort-key").text().trim() || "";
    const diff = (tds.eq(1).text().trim() || "").toUpperCase();
    const level = tds.eq(2).text().trim() || "";
    const chartConstStr = tds.eq(4).text().trim() || "";
    const chartConst = Number(chartConstStr);
    if (!title || !diff || !level) return;
    list.push({ title, diff, level, chartConst });
  });

  if (list.length === 0) {
    throw new Error("ongeki-score.net から譜面定数情報を1件も取得できませんでした（ページ構造変更の可能性）");
  }

  // Singularity 3曲の名寄せ（登場順で対応付け）
  const singularityIndexes = list
    .map((m, i) => (m.title === "Singularity" ? i : -1))
    .filter((i) => i !== -1);
  if (singularityIndexes.length === SINGULARITY_ORDER_CHARTCONST.length) {
    singularityIndexes.forEach((musicIdx, orderIdx) => {
      list[musicIdx].title = SINGULARITY_ORDER_CHARTCONST[orderIdx];
    });
  } else if (singularityIndexes.length > 0) {
    warnings.push(
      `Singularityの数が想定外です (${singularityIndexes.length}件 / 想定${SINGULARITY_ORDER_CHARTCONST.length}件)。該当行はマッチ対象外になる場合があります。`
    );
  }

  return { list, warnings };
}
