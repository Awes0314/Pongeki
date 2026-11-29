import { checkAdminAuth } from "@/utils/admin/auth";
import {
  createAdminSupabase,
  fetchAllCharts,
  fetchAllAliases,
  errorMessage,
  AliasRow,
  ChartRow,
} from "@/utils/admin/supabase";
import { generateChartId, calcPsRatings, normalizeTitle, suggestCandidates, Candidate } from "@/utils/admin/match";
import { fetchExternalChartConstList } from "@/utils/admin/ongekiScore";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type UpdateEntry = {
  id: string;
  title: string;
  diff: string;
  level: string;
  from: number | null;
  to: number;
  matchType: "exact" | "alias" | "normalized";
};

type UnmatchedGroup = {
  title: string;
  rows: { diff: string; level: string; chartConst: number | null }[];
  candidates: Candidate[];
};

/**
 * ongeki-score.net の譜面定数一覧を取得し、CHARTSと照合する
 * body: { apply?: boolean } … trueの場合、マッチした譜面の定数差分をCHARTSへ反映する
 */
export async function POST(request: Request) {
  const authError = checkAdminAuth(request);
  if (authError) return authError;

  try {
    const body = await request.json().catch(() => ({}));
    const apply: boolean = body?.apply !== false;

    const supabase = createAdminSupabase();
    const [{ list: external, warnings }, charts, aliases] = await Promise.all([
      fetchExternalChartConstList(),
      fetchAllCharts(supabase),
      fetchAllAliases(supabase).catch((e) => {
        throw new Error(
          `TITLE_ALIASESテーブルの取得に失敗しました。sql/20261129_title_aliases.sql をSupabaseで実行済みか確認してください: ${errorMessage(e)}`
        );
      }),
    ]);

    // 照合用インデックスを構築
    const chartById = new Map<string, ChartRow>();
    const titleSet = new Set<string>();
    const normMap = new Map<string, Set<string>>();
    for (const c of charts) {
      chartById.set(c.id, c);
      if (!titleSet.has(c.title)) {
        titleSet.add(c.title);
        const norm = normalizeTitle(c.title);
        if (!normMap.has(norm)) normMap.set(norm, new Set());
        normMap.get(norm)!.add(c.title);
      }
    }
    const officialTitles = Array.from(titleSet);

    const aliasMap = new Map<string, AliasRow>();
    for (const a of aliases) {
      if (a.source === "ongeki-score.net") aliasMap.set(a.alias_title, a);
    }

    const updates: UpdateEntry[] = [];
    const chartMissing: {
      extTitle: string;
      officialTitle: string;
      diff: string;
      level: string;
      chartConst: number | null;
      matchType: string;
    }[] = [];
    const unmatchedMap = new Map<string, { diff: string; level: string; chartConst: number | null }[]>();
    const normalizedPairs = new Map<string, string>(); // extTitle -> officialTitle
    const ignoredTitles = new Set<string>();
    let matchedCount = 0;
    let aliasMatchedCount = 0;
    let normalizedMatchedCount = 0;

    for (const ext of external) {
      // 1. alias → 2. 完全一致 → 3. 正規化一意一致 の順で公式曲名を解決
      let officialTitle: string | null = null;
      let matchType: UpdateEntry["matchType"] | null = null;

      const alias = aliasMap.get(ext.title);
      if (alias) {
        if (alias.status === "ignored") {
          ignoredTitles.add(ext.title);
          continue;
        }
        officialTitle = alias.official_title;
        matchType = "alias";
      } else if (titleSet.has(ext.title)) {
        officialTitle = ext.title;
        matchType = "exact";
      } else {
        const hits = normMap.get(normalizeTitle(ext.title));
        if (hits && hits.size === 1) {
          officialTitle = Array.from(hits)[0];
          matchType = "normalized";
        }
      }

      if (!officialTitle || !matchType) {
        if (!unmatchedMap.has(ext.title)) unmatchedMap.set(ext.title, []);
        unmatchedMap.get(ext.title)!.push({
          diff: ext.diff,
          level: ext.level,
          chartConst: Number.isFinite(ext.chartConst) ? ext.chartConst : null,
        });
        continue;
      }

      const id = generateChartId(officialTitle, ext.diff, ext.level);
      const chart = chartById.get(id);
      if (!chart) {
        // 曲名は解決できたがdiff/levelが一致する譜面が無い（レベル改定・削除譜面など）
        chartMissing.push({
          extTitle: ext.title,
          officialTitle,
          diff: ext.diff,
          level: ext.level,
          chartConst: Number.isFinite(ext.chartConst) ? ext.chartConst : null,
          matchType,
        });
        continue;
      }

      matchedCount++;
      if (matchType === "alias") aliasMatchedCount++;
      if (matchType === "normalized") {
        normalizedMatchedCount++;
        normalizedPairs.set(ext.title, officialTitle);
      }

      if (Number.isFinite(ext.chartConst) && chart.chart_const !== ext.chartConst) {
        updates.push({
          id,
          title: officialTitle,
          diff: ext.diff,
          level: ext.level,
          from: chart.chart_const,
          to: ext.chartConst,
          matchType,
        });
      }
    }

    // 差分をCHARTSへ反映（20件ずつ並列）
    let appliedCount = 0;
    const applyErrors: string[] = [];
    if (apply && updates.length > 0) {
      const CHUNK = 20;
      for (let i = 0; i < updates.length; i += CHUNK) {
        const chunk = updates.slice(i, i + CHUNK);
        const results = await Promise.all(
          chunk.map(async (u) => {
            const { error } = await supabase
              .from("CHARTS")
              .update({ chart_const: u.to, ...calcPsRatings(u.to) })
              .eq("id", u.id);
            return { u, error };
          })
        );
        for (const r of results) {
          if (r.error) {
            applyErrors.push(`${r.u.title} [${r.u.diff} ${r.u.level}]: ${r.error.message}`);
          } else {
            appliedCount++;
          }
        }
      }
    }

    // 未マッチ曲ごとに候補をサジェスト
    const unmatched: UnmatchedGroup[] = Array.from(unmatchedMap.entries()).map(([title, rows]) => ({
      title,
      rows,
      candidates: suggestCandidates(title, officialTitles),
    }));
    unmatched.sort((a, b) => a.title.localeCompare(b.title, "ja"));

    return Response.json({
      apply,
      warnings,
      externalCount: external.length,
      matchedCount,
      aliasMatchedCount,
      normalizedMatchedCount,
      ignoredTitles: Array.from(ignoredTitles),
      normalizedMatches: Array.from(normalizedPairs.entries()).map(([extTitle, officialTitle]) => ({
        extTitle,
        officialTitle,
      })),
      updates,
      appliedCount,
      applyErrors,
      chartMissing,
      unmatched,
    });
  } catch (e) {
    console.error(e);
    return Response.json({ error: errorMessage(e) }, { status: 500 });
  }
}
