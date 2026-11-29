"use client";
import { useCallback, useEffect, useState } from "react";
import styles from "../admin.module.css";

type AliasRow = {
  id: number;
  source: string;
  alias_title: string;
  official_title: string | null;
  status: "approved" | "ignored";
  note: string | null;
  created_at: string;
  updated_at: string;
};

const AdminAliasesPage = () => {
  const [aliases, setAliases] = useState<AliasRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [newAlias, setNewAlias] = useState("");
  const [newOfficial, setNewOfficial] = useState("");
  const [newStatus, setNewStatus] = useState<"approved" | "ignored">("approved");
  const [newNote, setNewNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/aliases");
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
      setAliases(json.aliases);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const add = async () => {
    setSubmitting(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/aliases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          aliasTitle: newAlias,
          officialTitle: newStatus === "approved" ? newOfficial : undefined,
          status: newStatus,
          note: newNote || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
      setMessage("aliasを保存しました");
      setNewAlias("");
      setNewOfficial("");
      setNewNote("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  };

  const remove = async (row: AliasRow) => {
    if (!confirm(`「${row.alias_title}」のaliasを削除しますか？`)) return;
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/admin/aliases?id=${row.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
      setMessage("削除しました");
      setAliases((prev) => prev.filter((a) => a.id !== row.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div>
      <h1 className={styles.pageTitle}>alias管理</h1>
      {error && <div className={styles.error}>{error}</div>}
      {message && <div className={styles.success}>{message}</div>}

      <div className={styles.panel}>
        <strong>手動追加</strong>
        <div className={styles.controls} style={{ marginTop: 8 }}>
          <input
            className={styles.input}
            style={{ minWidth: 220 }}
            placeholder="外部表記（alias）"
            value={newAlias}
            onChange={(e) => setNewAlias(e.target.value)}
          />
          <select
            className={styles.select}
            value={newStatus}
            onChange={(e) => setNewStatus(e.target.value as "approved" | "ignored")}
          >
            <option value="approved">approved（マッピング）</option>
            <option value="ignored">ignored（無視）</option>
          </select>
          {newStatus === "approved" && (
            <input
              className={styles.input}
              style={{ minWidth: 220 }}
              placeholder="公式曲名（CHARTSに存在する曲名）"
              value={newOfficial}
              onChange={(e) => setNewOfficial(e.target.value)}
            />
          )}
          <input
            className={styles.input}
            placeholder="メモ（任意）"
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
          />
          <button
            className={styles.button}
            onClick={add}
            disabled={submitting || !newAlias.trim() || (newStatus === "approved" && !newOfficial.trim())}
          >
            保存
          </button>
        </div>
      </div>

      {loading && <p>読み込み中...</p>}
      <div className={styles.scrollX}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>外部表記</th>
              <th>公式曲名</th>
              <th>状態</th>
              <th>メモ</th>
              <th>更新日時</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {aliases.map((a) => (
              <tr key={a.id}>
                <td>{a.alias_title}</td>
                <td>{a.official_title ?? <span className={styles.muted}>—</span>}</td>
                <td>
                  <span
                    className={`${styles.badge} ${
                      a.status === "approved" ? styles.badgeGreen : styles.badgeGray
                    }`}
                  >
                    {a.status}
                  </span>
                </td>
                <td>{a.note}</td>
                <td className={styles.mono}>{new Date(a.updated_at).toLocaleString("ja-JP")}</td>
                <td>
                  <button
                    className={`${styles.button} ${styles.buttonSmall} ${styles.buttonDanger}`}
                    onClick={() => remove(a)}
                  >
                    削除
                  </button>
                </td>
              </tr>
            ))}
            {!loading && aliases.length === 0 && (
              <tr>
                <td colSpan={6} className={styles.muted}>
                  aliasはまだ登録されていません
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default AdminAliasesPage;
