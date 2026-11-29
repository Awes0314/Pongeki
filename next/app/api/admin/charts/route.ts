import { checkAdminAuth } from "@/utils/admin/auth";
import { createAdminSupabase, errorMessage } from "@/utils/admin/supabase";
import { calcPsRatings } from "@/utils/admin/match";

export const dynamic = "force-dynamic";

/**
 * CHARTS検索
 * query: q(曲名部分一致) / diff / deleted(0|1|all) / missingConst(1) / limit / offset
 */
export async function GET(request: Request) {
  const authError = checkAdminAuth(request);
  if (authError) return authError;

  try {
    const url = new URL(request.url);
    const q = url.searchParams.get("q")?.trim() ?? "";
    const diff = url.searchParams.get("diff")?.trim() ?? "";
    const deleted = url.searchParams.get("deleted") ?? "0";
    const missingConst = url.searchParams.get("missingConst") === "1";
    const limit = Math.min(Number(url.searchParams.get("limit")) || 100, 500);
    const offset = Number(url.searchParams.get("offset")) || 0;

    const supabase = createAdminSupabase();
    let query = supabase
      .from("CHARTS")
      .select("id, title, diff, level, chart_const, tech_flag, delete_flag, updated_at", { count: "exact" });

    if (q) query = query.ilike("title", `%${q.replace(/[%_]/g, (m) => "\\" + m)}%`);
    if (diff) query = query.eq("diff", diff);
    if (deleted === "0") query = query.eq("delete_flag", false);
    if (deleted === "1") query = query.eq("delete_flag", true);
    if (missingConst) query = query.is("chart_const", null);

    const { data, count, error } = await query
      .order("title", { ascending: true })
      .order("diff", { ascending: true })
      .range(offset, offset + limit - 1);
    if (error) throw error;

    return Response.json({ charts: data ?? [], total: count ?? 0, limit, offset });
  } catch (e) {
    console.error(e);
    return Response.json({ error: errorMessage(e) }, { status: 500 });
  }
}

/**
 * CHARTS更新
 * body: { id: string; chartConst?: number | null; deleteFlag?: boolean; techFlag?: boolean }
 * chartConstを設定した場合はPSレーティングも再計算する
 */
export async function PATCH(request: Request) {
  const authError = checkAdminAuth(request);
  if (authError) return authError;

  try {
    const body = await request.json();
    const id: string = body?.id ?? "";
    if (!id) {
      return Response.json({ error: "id is required" }, { status: 400 });
    }

    const updateData: { [key: string]: number | boolean | null } = {};

    if ("chartConst" in body) {
      const v = body.chartConst;
      if (v === null) {
        updateData.chart_const = null;
        updateData.ps_5_rating = null;
        updateData.ps_4_rating = null;
        updateData.ps_3_rating = null;
        updateData.ps_2_rating = null;
        updateData.ps_1_rating = null;
      } else if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 20) {
        updateData.chart_const = v;
        Object.assign(updateData, calcPsRatings(v));
      } else {
        return Response.json({ error: "chartConst must be a number (0-20) or null" }, { status: 400 });
      }
    }
    if ("deleteFlag" in body) {
      if (typeof body.deleteFlag !== "boolean") {
        return Response.json({ error: "deleteFlag must be boolean" }, { status: 400 });
      }
      updateData.delete_flag = body.deleteFlag;
    }
    if ("techFlag" in body) {
      if (typeof body.techFlag !== "boolean") {
        return Response.json({ error: "techFlag must be boolean" }, { status: 400 });
      }
      updateData.tech_flag = body.techFlag;
    }

    if (Object.keys(updateData).length === 0) {
      return Response.json({ error: "no fields to update" }, { status: 400 });
    }

    const supabase = createAdminSupabase();
    const { data, error } = await supabase
      .from("CHARTS")
      .update(updateData)
      .eq("id", id)
      .select("id, title, diff, level, chart_const, tech_flag, delete_flag, updated_at");
    if (error) throw error;
    if (!data || data.length === 0) {
      return Response.json({ error: `id「${id}」の譜面が存在しません` }, { status: 404 });
    }

    return Response.json({ success: true, chart: data[0] });
  } catch (e) {
    console.error(e);
    return Response.json({ error: errorMessage(e) }, { status: 500 });
  }
}
