"use client";
import { useState } from "react";
import styles from "../admin.module.css";
import { ONGEKI_SCORE_SOURCE } from "@/utils/admin/ongekiScoreEntries";

type ExternalRow = { title: string; diff: string; level: string; chartConst: number };

// ongeki-score.net/music のHTML（表）から行を抽出する。ブラウザ側で処理して送信量を抑える
const parseOngekiScoreHtml = (html: string): ExternalRow[] => {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const rows: ExternalRow[] = [];
  doc.querySelectorAll("table tbody tr").forEach((tr) => {
    const tds = tr.querySelectorAll("td");
    if (tds.length < 4) return;
    const title = tds[0].querySelector("span.sort-key")?.textContent?.trim() ?? "";
    const diff = (tds[1].textContent ?? "").trim().toUpperCase();
    const level = (tds[2].textContent ?? "").trim();
    const chartConst = Number((tds[4] ?? tds[3]).textContent?.trim());
    if (title && diff && level && Number.isFinite(chartConst) && chartConst > 0) {
      rows.push({ title, diff, level, chartConst });
    }
  });
  return rows;
};

type Candidate = { title: string; score: number };
type UnmatchedGroup = {
  title: string;
  rows: { diff: string; level: string; chartConst: number }[];
  candidates: Candidate[];
};
type SyncResult = {
  apply: boolean;
  warnings: string[];
  sheetCount: number;
  matchedCount: number;
  aliasMatchedCount: number;
  normalizedMatchedCount: number;
  ruleCount: number;
  ignoredTitles: string[];
  normalizedMatches: { extTitle: string; officialTitle: string }[];
  updates: {
    id: string;
    title: string;
    diff: string;
    level: string;
    from: number | null;
    to: number;
    matchType: string;
  }[];
  appliedCount: number;
  applyErrors: string[];
  chartMissing: {
    extTitle: string;
    officialTitle: string;
    diff: string;
    level: string;
    chartConst: number;
    existingLevels: string[];
  }[];
  conflicts: {
    title: string;
    officialTitle: string;
    diff: string;
    level: string;
    chartId: string | null;
    values: number[];
  }[];
  stillMissing: { title: string; diff: string; level: string }[];
  unmatched: UnmatchedGroup[];
  unmatchedNoCandidate: string[];
  skippedDeletedCount: number;
};

const AdminSyncPage = () => {
  const [result, setResult] = useState<SyncResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // 未マッチグループごとの選択中の公式曲名
  const [selections, setSelections] = useState<{ [extTitle: string]: string }>({});
  const [busyTitle, setBusyTitle] = useState<string | null>(null);
  // 手動アップロードしたongeki-score.netのHTMLから抽出した行（nullならシートを使う）
  const [uploaded, setUploaded] = useState<{ name: string; rows: ExternalRow[] } | null>(null);
  const [useUpload, setUseUpload] = useState(false);
  const aliasSource = useUpload && uploaded ? ONGEKI_SCORE_SOURCE : undefined;

  const loadHtml = (name: string, html: string) => {
    try {
      const rows = parseOngekiScoreHtml(html);
      if (rows.length === 0) throw new Error("楽曲リストの表を読み取れませんでした（/music のHTMLか確認してください）");
      setUploaded({ name, rows });
      setUseUpload(true);
      setError(null);
      setMessage(`${name}: ${rows.length}行を読み取りました。下の「同期実行」で反映します。`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    loadHtml(file.name, await file.text());
  };

  const runSync = async (apply: boolean) => {
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          aliasSource ? { apply, source: aliasSource, entries: uploaded!.rows } : { apply }
        ),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
      setResult(json);
      const initial: { [t: string]: string } = {};
      for (const g of json.unmatched as UnmatchedGroup[]) {
        if (g.candidates.length > 0) initial[g.title] = g.candidates[0].title;
      }
      setSelections(initial);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const resolveConflict = async (chartId: string, title: string, value: number) => {
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/charts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: chartId, chartConst: value }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
      setMessage(`「${title}」の定数を ${value} に更新しました`);
      setResult((prev) =>
        prev ? { ...prev, conflicts: prev.conflicts.filter((c) => c.chartId !== chartId) } : prev
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const approve = async (group: UnmatchedGroup) => {
    const officialTitle = (selections[group.title] ?? "").trim();
    if (!officialTitle) {
      setError("公式曲名を選択または入力してください");
      return;
    }
    setBusyTitle(group.title);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/aliases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          aliasTitle: group.title,
          officialTitle,
          status: "approved",
          applyCharts: group.rows,
          source: aliasSource,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
      const errText = json.applyErrors?.length ? `（反映できなかった譜面: ${json.applyErrors.join(" / ")}）` : "";
      setMessage(
        `「${group.title}」→「${officialTitle}」をaliasとして承認し、${json.appliedCount}譜面に定数を反映しました${errText}`
      );
      setResult((prev) =>
        prev ? { ...prev, unmatched: prev.unmatched.filter((g) => g.title !== group.title) } : prev
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyTitle(null);
    }
  };

  const ignore = async (group: UnmatchedGroup) => {
    setBusyTitle(group.title);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/aliases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aliasTitle: group.title, status: "ignored", source: aliasSource }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
      setMessage(`「${group.title}」を無視リストに追加しました`);
      setResult((prev) =>
        prev ? { ...prev, unmatched: prev.unmatched.filter((g) => g.title !== group.title) } : prev
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyTitle(null);
    }
  };

  const saveNormalizedAlias = async (extTitle: string, officialTitle: string) => {
    setBusyTitle(extTitle);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/aliases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          aliasTitle: extTitle,
          officialTitle,
          status: "approved",
          note: "正規化自動マッチから保存",
          source: aliasSource,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
      setMessage(`「${extTitle}」→「${officialTitle}」をaliasとして保存しました`);
      setResult((prev) =>
        prev
          ? { ...prev, normalizedMatches: prev.normalizedMatches.filter((m) => m.extTitle !== extTitle) }
          : prev
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyTitle(null);
    }
  };

  return (
    <div>
      <h1 className={styles.pageTitle}>定数同期・承認</h1>
      <div className={styles.panel}>
        <p>
          譜面定数の一次情報（Googleスプレッドシート）を取得し、alias・正規化を使ってCHARTSと照合します。
          レベル10+以下の定数は固定ルール（10+→10.7、10→10.0 …）で設定します。
          「同期実行」は定数の差分をその場でCHARTSに書き込みます。
        </p>
        <div className={styles.controls}>
          <label className={styles.muted}>
            ongeki-score.net の楽曲リストHTMLを使う（シートを上書きせず、定数が未設定の譜面のみ補完）:{" "}
            <input
              type="file"
              accept=".html,.htm,text/html"
              onChange={(e) => onFile(e.target.files?.[0])}
            />
          </label>
        </div>
        <div className={styles.controls}>
          <textarea
            placeholder="または、HTMLのソースをここに貼り付け"
            rows={2}
            style={{ width: "100%" }}
            onChange={(e) => e.target.value.length > 1000 && loadHtml("貼り付け", e.target.value)}
          />
        </div>
        {uploaded && (
          <div className={styles.controls}>
            <label>
              <input type="checkbox" checked={useUpload} onChange={(e) => setUseUpload(e.target.checked)} />{" "}
              アップロード分（{uploaded.name} / {uploaded.rows.length}行）を使う
              {!useUpload && "（オフ: スプレッドシートを使用）"}
            </label>
          </div>
        )}
        <div className={styles.controls}>
          <button className={styles.button} onClick={() => runSync(true)} disabled={loading}>
            {loading ? "実行中..." : "同期実行（定数を反映）"}
          </button>
          <button
            className={`${styles.button} ${styles.buttonSecondary}`}
            onClick={() => runSync(false)}
            disabled={loading}
          >
            照合のみ（反映しない）
          </button>
        </div>
      </div>

      {error && <div className={styles.error}>{error}</div>}
      {message && <div className={styles.success}>{message}</div>}

      {result && (
        <>
          {result.warnings.length > 0 && (
            <div className={styles.error}>{result.warnings.join("\n")}</div>
          )}
          <div className={styles.cards}>
            <div className={styles.card}>
              <div className={styles.cardLabel}>シート譜面数</div>
              <div className={styles.cardValue}>{result.sheetCount}</div>
            </div>
            <div className={styles.card}>
              <div className={styles.cardLabel}>マッチ（うちalias / 正規化）</div>
              <div className={styles.cardValue}>
                {result.matchedCount}
                <span className={styles.muted}>
                  {" "}
                  ({result.aliasMatchedCount} / {result.normalizedMatchedCount})
                </span>
              </div>
            </div>
            <div className={styles.card}>
              <div className={styles.cardLabel}>{result.apply ? "定数反映" : "反映対象（未反映）"}</div>
              <div className={styles.cardValue}>
                {result.apply ? result.appliedCount : result.updates.length}
                <span className={styles.muted}> (うちルール {result.ruleCount})</span>
              </div>
            </div>
            <div className={styles.card}>
              <div className={styles.cardLabel}>未マッチ曲</div>
              <div
                className={`${styles.cardValue} ${
                  result.unmatched.length > 0 ? styles.cardValueWarn : styles.cardValueOk
                }`}
              >
                {result.unmatched.length}
              </div>
            </div>
            <div className={styles.card}>
              <div className={styles.cardLabel}>値の食い違い</div>
              <div
                className={`${styles.cardValue} ${
                  result.conflicts.length > 0 ? styles.cardValueWarn : styles.cardValueOk
                }`}
              >
                {result.conflicts.length}
              </div>
            </div>
            <div className={styles.card}>
              <div className={styles.cardLabel}>同期後も定数なし</div>
              <div
                className={`${styles.cardValue} ${
                  result.stillMissing.length > 0 ? styles.cardValueWarn : styles.cardValueOk
                }`}
              >
                {result.stillMissing.length}
              </div>
            </div>
          </div>

          {result.applyErrors.length > 0 && (
            <div className={styles.error}>反映エラー:{"\n"}{result.applyErrors.join("\n")}</div>
          )}

          {result.conflicts.length > 0 && (
            <>
              <h2 className={styles.sectionTitle}>
                シート内で定数が食い違う譜面（{result.conflicts.length}件）
              </h2>
              <p className={styles.muted}>採用する値をクリックすると、その譜面に反映します。</p>
              <div className={styles.scrollX}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>曲名</th>
                      <th>難易度</th>
                      <th>レベル</th>
                      <th>候補値</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.conflicts.map((c, i) => (
                      <tr key={i}>
                        <td>{c.officialTitle}</td>
                        <td>{c.diff}</td>
                        <td>{c.level}</td>
                        <td>
                          {c.chartId === null ? (
                            <span className={styles.muted}>対応する譜面なし: {c.values.join(" / ")}</span>
                          ) : (
                            c.values.map((v) => (
                              <button
                                key={v}
                                className={`${styles.button} ${styles.buttonSmall}`}
                                style={{ marginRight: 6 }}
                                onClick={() => resolveConflict(c.chartId!, c.officialTitle, v)}
                              >
                                {v}
                              </button>
                            ))
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {(result.unmatchedNoCandidate.length > 0 || result.skippedDeletedCount > 0) && (
            <details className={styles.panel}>
              <summary>
                公式一覧に無い曲として無視（削除済み曲: {result.skippedDeletedCount}曲 / 類似名なし:{" "}
                {result.unmatchedNoCandidate.length}曲）
              </summary>
              <p className={styles.muted}>{result.unmatchedNoCandidate.join(" / ")}</p>
            </details>
          )}

          {result.stillMissing.length > 0 && (
            <>
              <h2 className={styles.sectionTitle}>
                同期後も定数が未取得の有効譜面（{result.stillMissing.length}件）
              </h2>
              <p className={styles.muted}>
                シートに載っていない、または曲名表記・レベルが一致していない譜面です。下の未マッチ・不一致の一覧や「譜面データ」から対応してください。
              </p>
              <div className={styles.scrollX}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>曲名</th>
                      <th>難易度</th>
                      <th>レベル</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.stillMissing.map((c, i) => (
                      <tr key={i}>
                        <td>{c.title}</td>
                        <td>{c.diff}</td>
                        <td>{c.level}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <h2 className={styles.sectionTitle}>未マッチ曲（{result.unmatched.length}件）</h2>
          {result.unmatched.length === 0 && <p className={styles.muted}>未マッチはありません 🎉</p>}
          {result.unmatched.map((group) => (
            <div key={group.title} className={styles.unmatchedCard}>
              <div className={styles.unmatchedTitle}>{group.title}</div>
              <div className={styles.unmatchedRows}>
                {group.rows.map((r, i) => (
                  <span key={i} className={`${styles.badge} ${styles.badgeGray}`}>
                    {r.diff} {r.level}
                    {r.chartConst !== null ? ` (${r.chartConst})` : ""}
                  </span>
                ))}
              </div>
              <div className={styles.approveRow}>
                <select
                  className={styles.select}
                  value={
                    group.candidates.some((c) => c.title === selections[group.title])
                      ? selections[group.title]
                      : "__custom__"
                  }
                  onChange={(e) => {
                    const v = e.target.value;
                    setSelections((prev) => ({
                      ...prev,
                      [group.title]: v === "__custom__" ? "" : v,
                    }));
                  }}
                >
                  {group.candidates.map((c) => (
                    <option key={c.title} value={c.title}>
                      {c.title}（類似度 {Math.round(c.score * 100)}%）
                    </option>
                  ))}
                  <option value="__custom__">自由入力...</option>
                </select>
                <input
                  className={styles.input}
                  style={{ minWidth: 240 }}
                  placeholder="公式曲名（自由入力）"
                  value={selections[group.title] ?? ""}
                  onChange={(e) =>
                    setSelections((prev) => ({ ...prev, [group.title]: e.target.value }))
                  }
                />
                <button
                  className={`${styles.button} ${styles.buttonSmall}`}
                  onClick={() => approve(group)}
                  disabled={busyTitle === group.title}
                >
                  承認して定数反映
                </button>
                <button
                  className={`${styles.button} ${styles.buttonSmall} ${styles.buttonDanger}`}
                  onClick={() => ignore(group)}
                  disabled={busyTitle === group.title}
                >
                  無視する
                </button>
              </div>
            </div>
          ))}

          {result.normalizedMatches.length > 0 && (
            <>
              <h2 className={styles.sectionTitle}>
                正規化で自動マッチした曲（{result.normalizedMatches.length}件）
              </h2>
              <p className={styles.muted}>
                aliasとして保存しておくと、今後の照合で確実にマッチします。
              </p>
              <div className={styles.scrollX}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>外部表記</th>
                      <th>公式曲名</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.normalizedMatches.map((m) => (
                      <tr key={m.extTitle}>
                        <td>{m.extTitle}</td>
                        <td>{m.officialTitle}</td>
                        <td>
                          <button
                            className={`${styles.button} ${styles.buttonSmall}`}
                            onClick={() => saveNormalizedAlias(m.extTitle, m.officialTitle)}
                            disabled={busyTitle === m.extTitle}
                          >
                            aliasとして保存
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {result.chartMissing.length > 0 && (
            <>
              <h2 className={styles.sectionTitle}>
                曲名は一致したが譜面が見つからない（{result.chartMissing.length}件）
              </h2>
              <p className={styles.muted}>
                レベル改定や削除譜面の可能性があります。「譜面データ」ページで確認してください。
              </p>
              <div className={styles.scrollX}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>外部表記</th>
                      <th>公式曲名</th>
                      <th>難易度</th>
                      <th>レベル</th>
                      <th>定数</th>
                      <th>既存レベル</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.chartMissing.map((c, i) => (
                      <tr key={i}>
                        <td>{c.extTitle}</td>
                        <td>{c.officialTitle}</td>
                        <td>{c.diff}</td>
                        <td>{c.level}</td>
                        <td>{c.chartConst}</td>
                        <td>{c.existingLevels.join(", ") || "なし"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {result.updates.length > 0 && (
            <>
              <h2 className={styles.sectionTitle}>
                定数の差分（{result.updates.length}件{result.apply ? "・反映済み" : "・未反映"}）
              </h2>
              {!result.apply && (
                <div className={styles.controls}>
                  <button
                    className={styles.button}
                    disabled={loading}
                    onClick={() => {
                      if (window.confirm(`${result.updates.length}件の定数差分をすべてCHARTSに反映します。よろしいですか？`)) {
                        runSync(true);
                      }
                    }}
                  >
                    {loading ? "実行中..." : `差分${result.updates.length}件をすべて採用`}
                  </button>
                </div>
              )}
              <div className={styles.scrollX}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>曲名</th>
                      <th>難易度</th>
                      <th>レベル</th>
                      <th>変更前</th>
                      <th>変更後</th>
                      <th>マッチ方法</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.updates.map((u) => (
                      <tr key={u.id}>
                        <td>{u.title}</td>
                        <td>{u.diff}</td>
                        <td>{u.level}</td>
                        <td>{u.from ?? "null"}</td>
                        <td>{u.to}</td>
                        <td>{u.matchType}</td>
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

export default AdminSyncPage;
