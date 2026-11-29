import { createClient, SupabaseClient } from "@supabase/supabase-js";

/** CHARTSテーブルの行（adminで扱うサブセット） */
export type ChartRow = {
  id: string;
  title: string;
  diff: string;
  level: string;
  chart_const: number | null;
  tech_flag: boolean;
  delete_flag: boolean;
  updated_at: string;
};

/** TITLE_ALIASESテーブルの行 */
export type AliasRow = {
  id: number;
  source: string;
  alias_title: string;
  official_title: string | null;
  status: "approved" | "ignored";
  note: string | null;
  created_at: string;
  updated_at: string;
};

/** service_roleキーでのSupabaseクライアント（サーバー専用） */
export function createAdminSupabase(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not defined");
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

/** Error以外（SupabaseのPostgrestError等）も読めるメッセージに変換する */
export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}

/** CHARTS全件をページングで取得する */
export async function fetchAllCharts(supabase: SupabaseClient): Promise<ChartRow[]> {
  const PAGE_SIZE = 1000;
  const rows: ChartRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("CHARTS")
      .select("id, title, diff, level, chart_const, tech_flag, delete_flag, updated_at")
      .order("id")
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as ChartRow[]));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
}

/** TITLE_ALIASES全件を取得する */
export async function fetchAllAliases(supabase: SupabaseClient): Promise<AliasRow[]> {
  const PAGE_SIZE = 1000;
  const rows: AliasRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("TITLE_ALIASES")
      .select("*")
      .order("id")
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as AliasRow[]));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
}
