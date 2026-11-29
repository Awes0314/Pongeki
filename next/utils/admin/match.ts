import crypto from "crypto";

/**
 * 譜面と1対1で対応するidを生成する（batch/src/libs/function.ts と同一ロジック）
 * 楽曲名(string)をハッシュ化 + 難易度(string) + レベル(string)（"+"は"plus"に変換）
 */
export function generateChartId(title: string, diff: string, level: string): string {
  const hash = crypto.createHash("md5").update(title).digest("hex");
  const safeLevel = level.replace("+", "plus");
  return `${hash}_${diff}_${safeLevel}`;
}

/** 譜面定数からレベル表記を導出する（x.7以上なら"+"付き。例: 13.7→"13+", 13.6→"13"） */
export function deriveLevel(chartConst: number): string {
  const tenths = Math.round(chartConst * 10);
  const int = Math.floor(tenths / 10);
  return tenths % 10 >= 7 ? `${int}+` : `${int}`;
}

/** レベル10+以下は定数が固定（"10+"→10.7, "10"→10.0）。対象外ならnull */
export function fixedConstForLevel(level: string): number | null {
  const m = /^(\d+)(\+?)$/.exec(level);
  if (!m) return null;
  const n = Number(m[1]);
  if (n > 10) return null;
  return n + (m[2] ? 0.7 : 0);
}

/** 譜面定数からPSレーティング(☆1〜☆5)を算出する（batch/src/jobs/fetch.ts と同一ロジック） */
export function calcPsRatings(chartConst: number): {
  ps_5_rating: number;
  ps_4_rating: number;
  ps_3_rating: number;
  ps_2_rating: number;
  ps_1_rating: number;
} {
  const calc = (n: number) => Math.round((chartConst * chartConst * n / 1000) * 1000) / 1000;
  return {
    ps_5_rating: calc(5),
    ps_4_rating: calc(4),
    ps_3_rating: calc(3),
    ps_2_rating: calc(2),
    ps_1_rating: calc(1),
  };
}

/**
 * 曲名の表記ゆれを吸収する正規化（自動マッチ用・厳しめ）
 * - Unicode NFKC正規化（全角英数・半角カナ・全角チルダ等を統一）
 * - 波ダッシュ/チルダ類の統一
 * - 各種クォート・ダッシュの統一
 * - 連続空白の圧縮とtrim
 */
export function normalizeTitle(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[\u301C\u007E\uFF5E\u2053]/g, "~") // 〜 ~ ～ ⁓ → ~
    .replace(/[\u2018\u2019\u0060\u00B4]/g, "'") // ‘ ’ ` ´ → '
    .replace(/[\u201C\u201D]/g, '"') // “ ” → "
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, "-") // 各種ダッシュ → -
    .replace(/\s+/g, " ")
    .trim();
}

/** 候補サジェスト用のゆるい正規化（小文字化・空白と記号を除去） */
export function looseKey(s: string): string {
  return normalizeTitle(s)
    .toLowerCase()
    .replace(/[\s\u3000!?！？。、.,:;・"'~\-_()\[\]（）「」『』【】]/g, "");
}

/** レーベンシュタイン距離 */
export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i, ...Array(n).fill(0)];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[n];
}

export type Candidate = {
  title: string;
  /** 類似度 0〜1（1が完全一致） */
  score: number;
};

/**
 * 未マッチの外部曲名に対して、公式曲名の候補を類似度順に返す
 */
export function suggestCandidates(
  externalTitle: string,
  officialTitles: string[],
  limit = 5
): Candidate[] {
  const extLoose = looseKey(externalTitle);
  const results: Candidate[] = [];

  for (const title of officialTitles) {
    const offLoose = looseKey(title);
    let score: number;
    if (extLoose.length === 0 || offLoose.length === 0) {
      score = 0;
    } else if (extLoose === offLoose) {
      score = 1;
    } else if (offLoose.includes(extLoose) || extLoose.includes(offLoose)) {
      const ratio = Math.min(extLoose.length, offLoose.length) / Math.max(extLoose.length, offLoose.length);
      score = 0.7 + 0.25 * ratio;
    } else {
      const dist = levenshtein(extLoose, offLoose);
      const maxLen = Math.max(extLoose.length, offLoose.length);
      score = 1 - dist / maxLen;
    }
    if (score >= 0.5) {
      results.push({ title, score });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}
