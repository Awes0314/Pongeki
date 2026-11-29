"use client";
import { useCallback, useEffect, useState } from "react";
import styles from "../admin.module.css";

type ChartRow = {
  id: string;
  title: string;
  diff: string;
  level: string;
  chart_const: number | null;
  tech_flag: boolean;
  delete_flag: boolean;
  updated_at: string;
};

const DIFF_ORDER = ["BASIC", "ADVANCED", "EXPERT", "MASTER", "LUNATIC"];
const LIMIT = 100;

const AdminChartsPage = () => {
  const [charts, setCharts] = useState<ChartRow[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [diff, setDiff] = useState("");
  const [deleted, setDeleted] = useState("0");
  const [missingConst, setMissingConst] = useState(false);

  // 編集中の定数値（id → 入力文字列）
  const [constEdits, setConstEdits] = useState<{ [id: string]: string }>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const search = useCallback(
    async (newOffset: number) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          limit: String(LIMIT),
          offset: String(newOffset),
          deleted,
        });
        if (q.trim()) params.set("q", q.trim());
        if (diff) params.set("diff", diff);
        if (missingConst) params.set("missingConst", "1");
        const res = await fetch(`/api/admin/charts?${params.toString()}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
        setCharts(json.charts);
        setTotal(json.total);
        setOffset(newOffset);
        setConstEdits({});
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [q, diff, deleted, missingConst]
  );

  useEffect(() => {
    search(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patch = async (
    id: string,
    body: { chartConst?: number | null; deleteFlag?: boolean; techFlag?: boolean }
  ) => {
    setBusyId(id);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/charts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...body }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
      setCharts((prev) => prev.map((c) => (c.id === id ? json.chart : c)));
      setMessage(`「${json.chart.title}」[${json.chart.diff} ${json.chart.level}] を更新しました`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  };

  const saveConst = (c: ChartRow) => {
    const raw = (constEdits[c.id] ?? "").trim();
    if (raw === "") {
      patch(c.id, { chartConst: null });
      return;
    }
    const v = Number(raw);
    if (!Number.isFinite(v)) {
      setError("定数は数値で入力してください");
      return;
    }
    patch(c.id, { chartConst: v });
  };

  return (
    <div>
      <h1 className={styles.pageTitle}>譜面データ</h1>
      {error && <div className={styles.error}>{error}</div>}
      {message && <div className={styles.success}>{message}</div>}

      <div className={styles.panel}>
        <div className={styles.controls}>
          <input
            className={styles.input}
            style={{ minWidth: 220 }}
            placeholder="曲名（部分一致）"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") search(0);
            }}
          />
          <select className={styles.select} value={diff} onChange={(e) => setDiff(e.target.value)}>
            <option value="">すべての難易度</option>
            {DIFF_ORDER.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select className={styles.select} value={deleted} onChange={(e) => setDeleted(e.target.value)}>
            <option value="0">有効のみ</option>
            <option value="1">削除済みのみ</option>
            <option value="all">すべて</option>
          </select>
          <label>
            <input
              type="checkbox"
              checked={missingConst}
              onChange={(e) => setMissingConst(e.target.checked)}
            />{" "}
            定数なしのみ
          </label>
          <button className={styles.button} onClick={() => search(0)} disabled={loading}>
            検索
          </button>
          <span className={styles.muted}>
            {total}件中 {total === 0 ? 0 : offset + 1}〜{Math.min(offset + LIMIT, total)}件
          </span>
        </div>
      </div>

      {loading && <p>読み込み中...</p>}
      <div className={styles.scrollX}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>曲名</th>
              <th>難易度</th>
              <th>レベル</th>
              <th>定数</th>
              <th>テクチャレ</th>
              <th>状態</th>
              <th>更新日時</th>
            </tr>
          </thead>
          <tbody>
            {charts.map((c) => (
              <tr key={c.id}>
                <td>{c.title}</td>
                <td>{c.diff}</td>
                <td>{c.level}</td>
                <td>
                  <input
                    className={styles.constInput}
                    value={constEdits[c.id] ?? (c.chart_const === null ? "" : String(c.chart_const))}
                    onChange={(e) =>
                      setConstEdits((prev) => ({ ...prev, [c.id]: e.target.value }))
                    }
                  />{" "}
                  <button
                    className={`${styles.button} ${styles.buttonSmall}`}
                    onClick={() => saveConst(c)}
                    disabled={busyId === c.id || constEdits[c.id] === undefined}
                  >
                    保存
                  </button>
                </td>
                <td>
                  <button
                    className={`${styles.button} ${styles.buttonSmall} ${styles.buttonSecondary}`}
                    onClick={() => patch(c.id, { techFlag: !c.tech_flag })}
                    disabled={busyId === c.id}
                  >
                    {c.tech_flag ? "○" : "—"}
                  </button>
                </td>
                <td>
                  <button
                    className={`${styles.button} ${styles.buttonSmall} ${
                      c.delete_flag ? styles.buttonDanger : styles.buttonSecondary
                    }`}
                    onClick={() => {
                      const next = !c.delete_flag;
                      if (
                        confirm(
                          `「${c.title}」[${c.diff} ${c.level}] を${next ? "削除済み" : "有効"}に変更しますか？`
                        )
                      ) {
                        patch(c.id, { deleteFlag: next });
                      }
                    }}
                    disabled={busyId === c.id}
                    title="クリックで有効/削除を切り替え"
                  >
                    {c.delete_flag ? "削除済み" : "有効"}
                  </button>
                </td>
                <td className={styles.mono}>{new Date(c.updated_at).toLocaleString("ja-JP")}</td>
              </tr>
            ))}
            {!loading && charts.length === 0 && (
              <tr>
                <td colSpan={7} className={styles.muted}>
                  該当する譜面がありません
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className={styles.pagination}>
        <button
          className={`${styles.button} ${styles.buttonSecondary} ${styles.buttonSmall}`}
          onClick={() => search(Math.max(0, offset - LIMIT))}
          disabled={loading || offset === 0}
        >
          前へ
        </button>
        <button
          className={`${styles.button} ${styles.buttonSecondary} ${styles.buttonSmall}`}
          onClick={() => search(offset + LIMIT)}
          disabled={loading || offset + LIMIT >= total}
        >
          次へ
        </button>
      </div>
    </div>
  );
};

export default AdminChartsPage;
