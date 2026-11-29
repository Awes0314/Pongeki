"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import styles from "../admin.module.css";

type LogRow = {
  [key: string]: string | number | boolean | null;
};

const LIMIT = 100;

const AdminLogsPage = () => {
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [action, setAction] = useState("");
  const [user, setUser] = useState("");

  const load = useCallback(
    async (newOffset: number) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ limit: String(LIMIT), offset: String(newOffset) });
        if (action.trim()) params.set("action", action.trim());
        if (user.trim()) params.set("user", user.trim());
        const res = await fetch(`/api/admin/logs?${params.toString()}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
        setLogs(json.logs);
        setTotal(json.total);
        setOffset(newOffset);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [action, user]
  );

  useEffect(() => {
    load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 読み込んだ範囲内でのユーザー別集計
  const userSummary = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of logs) {
      const name = String(row.user_name ?? "") || "(未設定)";
      map.set(name, (map.get(name) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [logs]);

  const str = (v: LogRow[string], max = 60) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return s.length > max ? s.slice(0, max) + "…" : s;
  };

  return (
    <div>
      <h1 className={styles.pageTitle}>ログ</h1>
      {error && <div className={styles.error}>{error}</div>}

      <div className={styles.panel}>
        <div className={styles.controls}>
          <input
            className={styles.input}
            placeholder="action（完全一致）"
            value={action}
            onChange={(e) => setAction(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") load(0);
            }}
          />
          <input
            className={styles.input}
            placeholder="ユーザー名（部分一致）"
            value={user}
            onChange={(e) => setUser(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") load(0);
            }}
          />
          <button className={styles.button} onClick={() => load(0)} disabled={loading}>
            検索
          </button>
          <span className={styles.muted}>
            {total}件中 {total === 0 ? 0 : offset + 1}〜{Math.min(offset + LIMIT, total)}件
          </span>
        </div>
      </div>

      {userSummary.length > 0 && (
        <div className={styles.panel}>
          <strong>表示中{logs.length}件のユーザー内訳</strong>
          <div className={styles.unmatchedRows} style={{ marginTop: 8 }}>
            {userSummary.map(([name, count]) => (
              <span key={name} className={`${styles.badge} ${styles.badgeGray}`}>
                {name}: {count}
              </span>
            ))}
          </div>
        </div>
      )}

      {loading && <p>読み込み中...</p>}
      <div className={styles.scrollX}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>日時</th>
              <th>action</th>
              <th>ユーザー名</th>
              <th>ユーザーID</th>
              <th>UserAgent</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((row, i) => (
              <tr key={i}>
                <td className={styles.mono}>
                  {row.created_at ? new Date(String(row.created_at)).toLocaleString("ja-JP") : ""}
                </td>
                <td>{str(row.action)}</td>
                <td>{str(row.user_name)}</td>
                <td className={styles.mono}>{str(row.user_id)}</td>
                <td className={styles.muted} title={String(row.user_agent ?? "")}>
                  {str(row.user_agent, 80)}
                </td>
              </tr>
            ))}
            {!loading && logs.length === 0 && (
              <tr>
                <td colSpan={5} className={styles.muted}>
                  ログがありません
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className={styles.pagination}>
        <button
          className={`${styles.button} ${styles.buttonSecondary} ${styles.buttonSmall}`}
          onClick={() => load(Math.max(0, offset - LIMIT))}
          disabled={loading || offset === 0}
        >
          前へ
        </button>
        <button
          className={`${styles.button} ${styles.buttonSecondary} ${styles.buttonSmall}`}
          onClick={() => load(offset + LIMIT)}
          disabled={loading || offset + LIMIT >= total}
        >
          次へ
        </button>
      </div>
    </div>
  );
};

export default AdminLogsPage;
