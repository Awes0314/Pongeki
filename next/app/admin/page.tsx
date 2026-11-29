"use client";
import { useEffect, useState } from "react";
import styles from "./admin.module.css";

type Summary = {
  totalCharts: number;
  activeCount: number;
  deletedCount: number;
  activeByDiff: { [diff: string]: number };
  missingConstByDiff: { [diff: string]: number };
  missingConstCount: number;
  deletedWithConstCount: number;
  alias: { approved: number; ignored: number; tableExists: boolean };
  missingConst: { id: string; title: string; diff: string; level: string; techFlag: boolean }[];
  deletedWithConst: { id: string; title: string; diff: string; level: string; chartConst: number | null }[];
};

const DIFF_ORDER = ["BASIC", "ADVANCED", "EXPERT", "MASTER", "LUNATIC"];

const AdminDashboardPage = () => {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [diffFilter, setDiffFilter] = useState<string>("ALL");

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/admin/summary");
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
        setSummary(json);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const filteredMissing =
    summary?.missingConst.filter((c) => diffFilter === "ALL" || c.diff === diffFilter) ?? [];

  return (
    <div>
      <h1 className={styles.pageTitle}>ダッシュボード</h1>
      {error && <div className={styles.error}>{error}</div>}
      {loading && <p>読み込み中...</p>}
      {summary && (
        <>
          <div className={styles.cards}>
            <div className={styles.card}>
              <div className={styles.cardLabel}>有効譜面</div>
              <div className={styles.cardValue}>{summary.activeCount}</div>
            </div>
            <div className={styles.card}>
              <div className={styles.cardLabel}>削除済み譜面</div>
              <div className={styles.cardValue}>{summary.deletedCount}</div>
            </div>
            <div className={styles.card}>
              <div className={styles.cardLabel}>有効なのに定数なし</div>
              <div
                className={`${styles.cardValue} ${
                  summary.missingConstCount > 0 ? styles.cardValueWarn : styles.cardValueOk
                }`}
              >
                {summary.missingConstCount}
              </div>
            </div>
            <div className={styles.card}>
              <div className={styles.cardLabel}>alias (approved / ignored)</div>
              <div className={styles.cardValue}>
                {summary.alias.tableExists ? `${summary.alias.approved} / ${summary.alias.ignored}` : "—"}
              </div>
              {!summary.alias.tableExists && (
                <div className={styles.muted}>TITLE_ALIASESテーブル未作成</div>
              )}
            </div>
          </div>

          <div className={styles.panel}>
            <strong>難易度別: 有効譜面のうち定数なし</strong>
            <div className={styles.scrollX}>
              <table className={styles.table} style={{ marginTop: 8 }}>
                <thead>
                  <tr>
                    <th></th>
                    {DIFF_ORDER.map((d) => (
                      <th key={d}>{d}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th>有効譜面数</th>
                    {DIFF_ORDER.map((d) => (
                      <td key={d}>{summary.activeByDiff[d] ?? 0}</td>
                    ))}
                  </tr>
                  <tr>
                    <th>定数なし</th>
                    {DIFF_ORDER.map((d) => {
                      const v = summary.missingConstByDiff[d] ?? 0;
                      return (
                        <td key={d}>
                          {v > 0 ? <span className={styles.badgeRed + " " + styles.badge}>{v}</span> : v}
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <h2 className={styles.sectionTitle}>
            有効なのに譜面定数が未取得の譜面（{filteredMissing.length}件）
          </h2>
          <div className={styles.controls}>
            <select
              className={styles.select}
              value={diffFilter}
              onChange={(e) => setDiffFilter(e.target.value)}
            >
              <option value="ALL">すべての難易度</option>
              {DIFF_ORDER.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <span className={styles.muted}>
              「定数同期・承認」ページで同期を実行すると自動で埋まる場合があります
            </span>
          </div>
          <div className={styles.scrollX}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>曲名</th>
                  <th>難易度</th>
                  <th>レベル</th>
                  <th>テクチャレ</th>
                </tr>
              </thead>
              <tbody>
                {filteredMissing.map((c) => (
                  <tr key={c.id}>
                    <td>{c.title}</td>
                    <td>{c.diff}</td>
                    <td>{c.level}</td>
                    <td>{c.techFlag ? "○" : ""}</td>
                  </tr>
                ))}
                {filteredMissing.length === 0 && (
                  <tr>
                    <td colSpan={4} className={styles.muted}>
                      該当なし 🎉
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {summary.deletedWithConst.length > 0 && (
            <>
              <h2 className={styles.sectionTitle}>
                削除済みなのに定数が残っている譜面（{summary.deletedWithConst.length}件・参考）
              </h2>
              <div className={styles.scrollX}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>曲名</th>
                      <th>難易度</th>
                      <th>レベル</th>
                      <th>定数</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.deletedWithConst.map((c) => (
                      <tr key={c.id}>
                        <td>{c.title}</td>
                        <td>{c.diff}</td>
                        <td>{c.level}</td>
                        <td>{c.chartConst}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};

export default AdminDashboardPage;
