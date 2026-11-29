import { deriveLevel } from "./match";

/** alias管理上の外部ソース名 */
export const SHEET_SOURCE = "chartconst-sheet";

const SHEET_ID = process.env.ADMIN_CHARTCONST_SHEET_ID || "1iG6CYz-pHSfLKz0m2bXipsoC_YicJWSMxNt2QJVI2ZE";

/**
 * 取り込み対象タブ（gid）
 * 755815769 は旧→新の変動一覧で他タブと重複するため対象外
 */
const SHEET_GIDS = [
  1885837597, 607247191, 1614592040, 995212684, 1830291633, 664628079, 967700523, 407270408, 1837200947,
  1086958346, 1121689670,
];

const DIFFS = new Set(["BASIC", "ADVANCED", "EXPERT", "MASTER", "LUNATIC"]);

export type SheetEntry = {
  title: string;
  diff: string;
  /** 定数から導出したレベル（"13+" など） */
  level: string;
  chartConst: number;
  gid: number;
};

/** 引用符・改行対応の簡易CSVパーサ */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** 1タブ分をパースする。ヘッダ行（1行目）の「X | 難易度(譜面) | ... | (新)定数」をブロックとして検出する */
function parseTab(rows: string[][], gid: number): SheetEntry[] {
  if (rows.length === 0) return [];
  const header = rows[0].map((h) => h.trim());
  const entries: SheetEntry[] = [];

  for (let c = 0; c < header.length - 1; c++) {
    if (header[c] === "" || (header[c + 1] !== "難易度" && header[c + 1] !== "譜面")) continue;

    let end = c;
    while (end + 1 < header.length && header[end + 1] !== "") end++;
    const cols = header.slice(c, end + 1);
    let constIdx = cols.findIndex((h) => h === "新定数");
    if (constIdx < 0) constIdx = cols.findIndex((h) => h.includes("定数"));
    if (constIdx < 0) continue;

    for (let r = 1; r < rows.length; r++) {
      const title = (rows[r][c] ?? "").trim();
      const diff = (rows[r][c + 1] ?? "").trim().toUpperCase();
      const constStr = (rows[r][c + constIdx] ?? "").trim();
      if (!title || title.startsWith("↓") || !DIFFS.has(diff)) continue;
      if (!/^\d+(\.\d+)?$/.test(constStr)) continue;
      const chartConst = Number(constStr);
      entries.push({ title, diff, level: deriveLevel(chartConst), chartConst, gid });
    }
  }
  return entries;
}

/** スプレッドシート（閲覧のみ・CSVエクスポート）から譜面定数を取得する */
export async function fetchSheetChartConsts(): Promise<{ entries: SheetEntry[]; warnings: string[] }> {
  const warnings: string[] = [];
  const entries: SheetEntry[] = [];

  const results = await Promise.all(
    SHEET_GIDS.map(async (gid) => {
      const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${gid}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(`スプレッドシートの取得に失敗しました (gid=${gid}, HTTP ${res.status})`);
      return { gid, text: await res.text() };
    })
  );

  for (const { gid, text } of results) {
    const parsed = parseTab(parseCsv(text), gid);
    if (parsed.length === 0) {
      warnings.push(`gid=${gid}: 譜面定数を1件も読み取れませんでした（レイアウト変更の可能性）`);
    }
    entries.push(...parsed);
  }

  if (entries.length === 0) {
    throw new Error("スプレッドシートから譜面定数を1件も取得できませんでした");
  }
  return { entries, warnings };
}
