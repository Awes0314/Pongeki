import { checkAdminAuth } from "@/utils/admin/auth";
import { createAdminSupabase, errorMessage } from "@/utils/admin/supabase";

export const dynamic = "force-dynamic";

/**
 * LOGテーブル閲覧
 * query: limit / offset / action(完全一致) / user(user_name部分一致)
 */
export async function GET(request: Request) {
  const authError = checkAdminAuth(request);
  if (authError) return authError;

  try {
    const url = new URL(request.url);
    const limit = Math.min(Number(url.searchParams.get("limit")) || 100, 500);
    const offset = Number(url.searchParams.get("offset")) || 0;
    const action = url.searchParams.get("action")?.trim() ?? "";
    const user = url.searchParams.get("user")?.trim() ?? "";

    const supabase = createAdminSupabase();
    let query = supabase.from("LOG").select("*", { count: "exact" });
    if (action) query = query.eq("action", action);
    if (user) query = query.ilike("user_name", `%${user.replace(/[%_]/g, (m) => "\\" + m)}%`);

    const { data, count, error } = await query
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);
    if (error) throw error;

    return Response.json({ logs: data ?? [], total: count ?? 0, limit, offset });
  } catch (e) {
    console.error(e);
    return Response.json({ error: errorMessage(e) }, { status: 500 });
  }
}
