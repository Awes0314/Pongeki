import { checkAdminAuth } from "@/utils/admin/auth";
import { createAdminSupabase, fetchAllCharts, fetchAllAliases, errorMessage } from "@/utils/admin/supabase";

export const dynamic = "force-dynamic";

/**
 * ダッシュボード用サマリー
 * 「ongeki.netにある楽曲（delete_flag=false）は譜面定数が取得できている」
 * という理想状態からの乖離を可視化する
 */
export async function GET(request: Request) {
  const authError = checkAdminAuth(request);
  if (authError) return authError;

  try {
    const supabase = createAdminSupabase();
    const charts = await fetchAllCharts(supabase);

    const aliasSummary = { approved: 0, ignored: 0, tableExists: true };
    try {
      const aliases = await fetchAllAliases(supabase);
      aliasSummary.approved = aliases.filter((a) => a.status === "approved").length;
      aliasSummary.ignored = aliases.filter((a) => a.status === "ignored").length;
    } catch {
      aliasSummary.tableExists = false;
    }

    const active = charts.filter((c) => !c.delete_flag);
    const deleted = charts.filter((c) => c.delete_flag);
    const missingConst = active.filter((c) => c.chart_const === null);
    const deletedWithConst = deleted.filter((c) => c.chart_const !== null);

    const countBy = (rows: typeof charts) => {
      const map: { [diff: string]: number } = {};
      for (const c of rows) map[c.diff] = (map[c.diff] ?? 0) + 1;
      return map;
    };

    return Response.json({
      totalCharts: charts.length,
      activeCount: active.length,
      deletedCount: deleted.length,
      activeByDiff: countBy(active),
      missingConstByDiff: countBy(missingConst),
      missingConstCount: missingConst.length,
      deletedWithConstCount: deletedWithConst.length,
      alias: aliasSummary,
      missingConst: missingConst
        .map((c) => ({ id: c.id, title: c.title, diff: c.diff, level: c.level, techFlag: c.tech_flag }))
        .sort((a, b) => a.title.localeCompare(b.title, "ja")),
      deletedWithConst: deletedWithConst.map((c) => ({
        id: c.id,
        title: c.title,
        diff: c.diff,
        level: c.level,
        chartConst: c.chart_const,
      })),
    });
  } catch (e) {
    console.error(e);
    return Response.json({ error: errorMessage(e) }, { status: 500 });
  }
}
