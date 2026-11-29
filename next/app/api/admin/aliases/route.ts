import { checkAdminAuth } from "@/utils/admin/auth";
import { createAdminSupabase, fetchAllAliases, errorMessage } from "@/utils/admin/supabase";
import { generateChartId, calcPsRatings } from "@/utils/admin/match";
import { SHEET_SOURCE } from "@/utils/admin/chartConstSheet";
import { ONGEKI_SCORE_SOURCE } from "@/utils/admin/ongekiScoreEntries";

export const dynamic = "force-dynamic";

/** alias一覧取得 */
export async function GET(request: Request) {
  const authError = checkAdminAuth(request);
  if (authError) return authError;

  try {
    const supabase = createAdminSupabase();
    const aliases = await fetchAllAliases(supabase);
    aliases.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return Response.json({ aliases });
  } catch (e) {
    console.error(e);
    return Response.json({ error: errorMessage(e) }, { status: 500 });
  }
}

/**
 * alias登録（承認/無視）
 * body: {
 *   aliasTitle: string;
 *   status: "approved" | "ignored";
 *   officialTitle?: string;          … approvedの場合必須。CHARTSに実在する曲名のみ許可
 *   note?: string;
 *   applyCharts?: { diff: string; level: string; chartConst: number }[];
 *     … 指定された場合、officialTitleで該当譜面の定数を即時反映する
 * }
 */
export async function POST(request: Request) {
  const authError = checkAdminAuth(request);
  if (authError) return authError;

  try {
    const body = await request.json();
    const aliasTitle: string = (body?.aliasTitle ?? "").trim();
    const status: string = body?.status ?? "approved";
    const officialTitle: string | null = body?.officialTitle ? String(body.officialTitle).trim() : null;
    const note: string | null = body?.note ? String(body.note) : null;
    const applyCharts: { diff: string; level: string; chartConst: number }[] = Array.isArray(body?.applyCharts)
      ? body.applyCharts
      : [];

    if (!aliasTitle) {
      return Response.json({ error: "aliasTitle is required" }, { status: 400 });
    }
    if (status !== "approved" && status !== "ignored") {
      return Response.json({ error: "status must be 'approved' or 'ignored'" }, { status: 400 });
    }
    if (status === "approved" && !officialTitle) {
      return Response.json({ error: "officialTitle is required when status is 'approved'" }, { status: 400 });
    }

    const supabase = createAdminSupabase();

    // 公式曲名のtypo防止: CHARTSに実在する曲名かチェック
    if (status === "approved" && officialTitle) {
      const { data: exists, error: checkError } = await supabase
        .from("CHARTS")
        .select("id")
        .eq("title", officialTitle)
        .limit(1);
      if (checkError) throw checkError;
      if (!exists || exists.length === 0) {
        return Response.json(
          { error: `公式曲名「${officialTitle}」はCHARTSに存在しません` },
          { status: 400 }
        );
      }
    }

    const { error: upsertError } = await supabase.from("TITLE_ALIASES").upsert(
      {
        source: body?.source === ONGEKI_SCORE_SOURCE ? ONGEKI_SCORE_SOURCE : SHEET_SOURCE,
        alias_title: aliasTitle,
        official_title: status === "approved" ? officialTitle : null,
        status,
        note,
      },
      { onConflict: "source,alias_title" }
    );
    if (upsertError) throw upsertError;

    // 譜面定数の即時反映
    let appliedCount = 0;
    const applyErrors: string[] = [];
    if (status === "approved" && officialTitle && applyCharts.length > 0) {
      for (const c of applyCharts) {
        if (!Number.isFinite(c.chartConst)) continue;
        const id = generateChartId(officialTitle, c.diff, c.level);
        const { data: rows, error: selectError } = await supabase
          .from("CHARTS")
          .select("id")
          .eq("id", id)
          .limit(1);
        if (selectError) {
          applyErrors.push(`[${c.diff} ${c.level}]: ${selectError.message}`);
          continue;
        }
        if (!rows || rows.length === 0) {
          applyErrors.push(`[${c.diff} ${c.level}]: 該当する譜面がCHARTSに存在しません`);
          continue;
        }
        const { error: updateError } = await supabase
          .from("CHARTS")
          .update({ chart_const: c.chartConst, ...calcPsRatings(c.chartConst) })
          .eq("id", id);
        if (updateError) {
          applyErrors.push(`[${c.diff} ${c.level}]: ${updateError.message}`);
        } else {
          appliedCount++;
        }
      }
    }

    return Response.json({ success: true, appliedCount, applyErrors });
  } catch (e) {
    console.error(e);
    return Response.json({ error: errorMessage(e) }, { status: 500 });
  }
}

/** alias削除 ?id=123 */
export async function DELETE(request: Request) {
  const authError = checkAdminAuth(request);
  if (authError) return authError;

  try {
    const url = new URL(request.url);
    const id = Number(url.searchParams.get("id"));
    if (!Number.isFinite(id)) {
      return Response.json({ error: "id is required" }, { status: 400 });
    }
    const supabase = createAdminSupabase();
    const { error } = await supabase.from("TITLE_ALIASES").delete().eq("id", id);
    if (error) throw error;
    return Response.json({ success: true });
  } catch (e) {
    console.error(e);
    return Response.json({ error: errorMessage(e) }, { status: 500 });
  }
}
