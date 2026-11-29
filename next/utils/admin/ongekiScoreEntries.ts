export const ONGEKI_SCORE_SOURCE = "ongeki-score.net";

export type ExternalEntry = { title: string; diff: string; level: string; chartConst: number };

const SINGULARITY_ARCAEA = "Singularity - ETIA.「Arcaea」";
const SINGULARITY_MJ = "Singularity - SEGA SOUND STAFF「セガNET麻雀 MJ」";
const SINGULARITY_TECHNOPLANET = "Singularity - technoplanet";
// ongeki-score.net/music 上の出現順（batch/src/libs/var.ts の SINGULARITY_ORDER_CHARTCONST と同じ）
const SINGULARITY_ORDER = [
  ...Array(4).fill(SINGULARITY_TECHNOPLANET),
  ...Array(4).fill(SINGULARITY_ARCAEA),
  ...Array(4).fill(SINGULARITY_MJ),
];

/** クライアントから受け取った行を検証し、同名Singularityを出現順で公式名に振り分ける */
export function normalizeExternalEntries(raw: unknown): { entries: ExternalEntry[]; warnings: string[] } {
  const warnings: string[] = [];
  const entries: ExternalEntry[] = [];
  if (!Array.isArray(raw)) return { entries, warnings };
  for (const r of raw) {
    const title = String(r?.title ?? "").trim();
    const diff = String(r?.diff ?? "").trim().toUpperCase();
    const level = String(r?.level ?? "").trim();
    const chartConst = Number(r?.chartConst);
    if (!title || !diff || !level || !Number.isFinite(chartConst) || chartConst <= 0) continue;
    entries.push({ title, diff, level, chartConst });
  }
  const idx = entries.map((e, i) => (e.title === "Singularity" ? i : -1)).filter((i) => i !== -1);
  if (idx.length === SINGULARITY_ORDER.length) {
    idx.forEach((entryIdx, order) => {
      entries[entryIdx].title = SINGULARITY_ORDER[order];
    });
  } else if (idx.length > 0) {
    warnings.push(`Singularityの数が想定外です (${idx.length})`);
  }
  return { entries, warnings };
}
