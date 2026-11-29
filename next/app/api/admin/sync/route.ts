import { checkAdminAuth } from "@/utils/admin/auth";
import {
  createAdminSupabase,
  fetchAllCharts,
  fetchAllAliases,
  errorMessage,
  AliasRow,
  ChartRow,
} from "@/utils/admin/supabase";
import {
  calcPsRatings,
  fixedConstForLevel,
  normalizeTitle,
  suggestCandidates,
  Candidate,
} from "@/utils/admin/match";
import { ONGEKI_SCORE_SOURCE, normalizeExternalEntries } from "@/utils/admin/ongekiScoreEntries";
import { fetchSheetChartConsts, SHEET_SOURCE, SheetEntry } from "@/utils/admin/chartConstSheet";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type MatchType = "exact" | "alias" | "normalized" | "rule";

type UpdateEntry = {
  id: string;
  title: string;
  diff: string;
  level: string;
  from: number | null;
  to: number;
  matchType: MatchType;
};

type UnmatchedGroup = {
  title: string;
  rows: { diff: string; level: string; chartConst: number }[];
  candidates: Candidate[];
};

type Conflict = {
  title: string;
  officialTitle: string;
  diff: string;
  level: string;
  chartId: string | null;
  values: number[];
};

/**
 * 一次情報（スプレッドシート）の譜面定数とCHARTSを照合し、差分を反映する
 * - レベル10+以下の定数はルールで固定
 * - それ以外はシートの値。曲名の表記ゆれ（unmatched）とタブ間の値の食い違い（conflicts）は手動承認
 * body: { apply?: boolean }
 */
export async function POST(request: Request) {
  const authError = checkAdminAuth(request);
  if (authError) return authError;

  try {
    const body = await request.json().catch(() => ({}));
    const apply: boolean = body?.apply !== false;
    // source=ongeki-score.net: 手動アップロードされたHTMLから抽出した行を使う（定数未設定の譜面のみ補完）
    const isOngekiScore = body?.source === ONGEKI_SCORE_SOURCE;
    const aliasSource = isOngekiScore ? ONGEKI_SCORE_SOURCE : SHEET_SOURCE;

    const loadEntries = async (): Promise<{ entries: SheetEntry[]; warnings: string[] }> => {
      if (!isOngekiScore) return fetchSheetChartConsts();
      const { entries, warnings } = normalizeExternalEntries(body?.entries);
      if (entries.length === 0) throw new Error("アップロードされたHTMLから譜面を読み取れませんでした");
      return { entries: entries.map((e) => ({ ...e, gid: 0 })), warnings };
    };

    const supabase = createAdminSupabase();
    const [{ entries, warnings }, charts, aliases] = await Promise.all([
      loadEntries(),
      fetchAllCharts(supabase),
      fetchAllAliases(supabase).catch((e) => {
        throw new Error(
          `TITLE_ALIASESテーブルの取得に失敗しました。sql/20261129_title_aliases.sql をSupabaseで実行済みか確認してください: ${errorMessage(e)}`
        );
      }),
    ]);

    // 照合用インデックス
    const chartsByTitleDiff = new Map<string, ChartRow[]>();
    const titleSet = new Set<string>();
    const normMap = new Map<string, Set<string>>();
    for (const c of charts) {
      const key = `${c.title}|${c.diff}`;
      if (!chartsByTitleDiff.has(key)) chartsByTitleDiff.set(key, []);
      chartsByTitleDiff.get(key)!.push(c);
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
      if (a.source === aliasSource) aliasMap.set(a.alias_title, a);
    }

    // シート内の重複（タブ間）をまとめる: 曲名+難易度+導出レベル ごとに定数の集合を持つ
    const grouped = new Map<string, { entry: SheetEntry; values: Set<number> }>();
    for (const e of entries) {
      const key = `${e.title}|${e.diff}|${e.level}`;
      const g = grouped.get(key);
      if (g) g.values.add(e.chartConst);
      else grouped.set(key, { entry: e, values: new Set([e.chartConst]) });
    }

    const updatesById = new Map<string, UpdateEntry>();
    const conflicts: Conflict[] = [];
    const chartMissing: {
      extTitle: string;
      officialTitle: string;
      diff: string;
      level: string;
      chartConst: number;
      existingLevels: string[];
    }[] = [];
    const unmatchedMap = new Map<string, UnmatchedGroup["rows"]>();
    const normalizedPairs = new Map<string, string>();
    const ignoredTitles = new Set<string>();
    let matchedCount = 0;
    let aliasMatchedCount = 0;
    let normalizedMatchedCount = 0;

    const pushUpdate = (chart: ChartRow, to: number, matchType: MatchType) => {
      if (chart.chart_const === to) return;
      updatesById.set(chart.id, {
        id: chart.id,
        title: chart.title,
        diff: chart.diff,
        level: chart.level,
        from: chart.chart_const,
        to,
        matchType,
      });
    };

    // 1. レベル10+以下はルールで固定（有効譜面のみ）
    for (const c of charts) {
      if (c.delete_flag) continue;
      const fixed = fixedConstForLevel(c.level);
      if (fixed !== null) pushUpdate(c, fixed, "rule");
    }

    // 2. シートの値を曲名解決→譜面照合
    for (const { entry, values } of grouped.values()) {
      let officialTitle: string | null = null;
      let matchType: MatchType | null = null;

      const alias = aliasMap.get(entry.title);
      if (alias) {
        if (alias.status === "ignored") {
          ignoredTitles.add(entry.title);
          continue;
        }
        officialTitle = alias.official_title;
        matchType = "alias";
      } else if (titleSet.has(entry.title)) {
        officialTitle = entry.title;
        matchType = "exact";
      } else {
        const hits = normMap.get(normalizeTitle(entry.title));
        if (hits && hits.size === 1) {
          officialTitle = Array.from(hits)[0];
          matchType = "normalized";
        }
      }

      if (!officialTitle || !matchType) {
        if (!unmatchedMap.has(entry.title)) unmatchedMap.set(entry.title, []);
        for (const v of values) {
          unmatchedMap.get(entry.title)!.push({ diff: entry.diff, level: entry.level, chartConst: v });
        }
        continue;
      }

      const sameKey = chartsByTitleDiff.get(`${officialTitle}|${entry.diff}`) ?? [];
      const levelHits = sameKey.filter((c) => c.level === entry.level);
      const chart = levelHits.find((c) => !c.delete_flag) ?? levelHits[0];

      if (values.size > 1) {
        conflicts.push({
          title: entry.title,
          officialTitle,
          diff: entry.diff,
          level: entry.level,
          chartId: chart?.id ?? null,
          values: Array.from(values).sort((a, b) => a - b),
        });
        continue;
      }
      const chartConst = Array.from(values)[0];

      if (!chart) {
        chartMissing.push({
          extTitle: entry.title,
          officialTitle,
          diff: entry.diff,
          level: entry.level,
          chartConst,
          existingLevels: sameKey.map((c) => c.level),
        });
        continue;
      }

      matchedCount++;
      if (matchType === "alias") aliasMatchedCount++;
      if (matchType === "normalized") {
        normalizedMatchedCount++;
        normalizedPairs.set(entry.title, officialTitle);
      }
      // ルール固定の譜面はシートの値で上書きしない
      // ongeki-score.net由来は一次情報（シート）を上書きしない
      if (fixedConstForLevel(chart.level) === null && (!isOngekiScore || chart.chart_const === null)) {
        pushUpdate(chart, chartConst, matchType);
      }
    }

    const updates = Array.from(updatesById.values());
    const updatedIds = new Set(updates.map((u) => u.id));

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
          if (r.error) applyErrors.push(`${r.u.title} [${r.u.diff} ${r.u.level}]: ${r.error.message}`);
          else appliedCount++;
        }
      }
    }

    // 同期後も定数が無い有効譜面（理想状態からの残り）
    const stillMissing = charts
      .filter((c) => !c.delete_flag && c.chart_const === null && !updatedIds.has(c.id))
      .map((c) => ({ title: c.title, diff: c.diff, level: c.level }));

    const unmatched: UnmatchedGroup[] = Array.from(unmatchedMap.entries()).map(([title, rows]) => ({
      title,
      rows,
      candidates: suggestCandidates(title, officialTitles),
    }));
    unmatched.sort((a, b) => a.title.localeCompare(b.title, "ja"));

    return Response.json({
      apply,
      warnings,
      sheetCount: grouped.size,
      matchedCount,
      aliasMatchedCount,
      normalizedMatchedCount,
      ruleCount: updates.filter((u) => u.matchType === "rule").length,
      ignoredTitles: Array.from(ignoredTitles),
      normalizedMatches: Array.from(normalizedPairs.entries()).map(([extTitle, officialTitle]) => ({
        extTitle,
        officialTitle,
      })),
      updates,
      appliedCount,
      applyErrors,
      chartMissing,
      conflicts,
      stillMissing,
      unmatched,
    });
  } catch (e) {
    console.error(e);
    return Response.json({ error: errorMessage(e) }, { status: 500 });
  }
}
