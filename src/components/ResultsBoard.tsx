"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { TOTAL_QUESTIONS } from "@/lib/omr/layout";
import { gradeFromPercent, questionAnalysis } from "@/lib/scoring";
import { Badge, Bar } from "@/components/ui";
import { isBrowser, loadDB, saveDB, type DeviceDB } from "@/lib/offline";

export type ResultRow = {
  id: string;
  rollNumber: string;
  studentName: string;
  className: string;
  answers: string;
  status: string;
  captureMode: string;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  ambiguousCount: number;
  score: number;
  scorePercent: number;
  avgConfidence: number;
  processingMs: number;
  capturedAt: string;
  deviceInfo: string | null;
  rank: number;
  award: string;
  grade: string;
};

export type LeaderboardEntry = {
  rank: number;
  award: string;
  rollNumber: string;
  studentName: string;
  className: string;
  scorePercent: number;
  score: number;
  grade: string;
  id: string;
};

type Props = {
  scans: ResultRow[];
  leaderboard: LeaderboardEntry[];
  answerKey: { answers: string; name: string; examTitle: string; sheetCode: string } | null;
  classes: string[];
};

type SortKey = "roll" | "score" | "recent";

export function ResultsBoard({ scans, leaderboard, answerKey, classes }: Props) {
  const [query, setQuery] = useState("");
  const [cls, setCls] = useState("all");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState<SortKey>("roll");
  const [db, setDb] = useState<DeviceDB | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<{ kind: "ok" | "bad"; text: string } | null>(null);
  const [history, setHistory] = useState<
    { id: string; deviceLabel: string | null; recordsPushed: number; recordsAccepted: number; status: string; createdAt: string }[]
  >([]);
  const [sheetsCfg, setSheetsCfg] = useState<{ configured: boolean } | null>(null);
  const [sheetsBusy, setSheetsBusy] = useState(false);
  const [sheetsMsg, setSheetsMsg] = useState<{ kind: "ok" | "bad"; text: string } | null>(null);

  useEffect(() => {
    fetch("/api/export/sheets")
      .then((r) => r.json())
      .then((d: { configured?: boolean }) => setSheetsCfg({ configured: !!d.configured }))
      .catch(() => setSheetsCfg({ configured: false }));
  }, []);

  async function syncToSheets() {
    setSheetsBusy(true);
    setSheetsMsg(null);
    try {
      const res = await fetch("/api/export/sheets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ class: cls === "all" ? "all" : cls }),
      });
      const data = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        setSheetsMsg({
          kind: "bad",
          text: `Not configured — ${(data.message as string) ?? `HTTP ${res.status}`}. ${data.hint ? String(data.hint) : ""}`,
        });
      } else {
        setSheetsMsg({
          kind: "ok",
          text: `Synced to Google Sheets: ${data.updated ?? 0} updated · ${data.appended ?? 0} appended · ${data.awards ?? 0} award rows. ${data.url ? String(data.url) : ""}`,
        });
      }
    } catch (err) {
      setSheetsMsg({ kind: "bad", text: `Sync failed · ${err instanceof Error ? err.message : err}` });
    }
    setSheetsBusy(false);
  }

  useEffect(() => {
    if (!isBrowser()) return;
    setDb(loadDB());
    fetch("/api/sync")
      .then((r) => r.json())
      .then((d: { history?: typeof history }) => setHistory(d.history ?? []))
      .catch(() => undefined);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = scans.filter((s) => {
      if (cls !== "all" && s.className !== cls) return false;
      if (status !== "all" && s.status !== status) return false;
      if (q && !`${s.rollNumber} ${s.studentName}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const sorted = [...rows];
    if (sort === "roll")
      sorted.sort((a, b) => a.className.localeCompare(b.className) || a.rollNumber.localeCompare(b.rollNumber));
    if (sort === "score") sorted.sort((a, b) => b.scorePercent - a.scorePercent);
    if (sort === "recent") sorted.sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
    return sorted;
  }, [scans, query, cls, status, sort]);

  const analysis = useMemo(
    () => (answerKey ? questionAnalysis(filtered.map((s) => s.answers), answerKey.answers) : []),
    [filtered, answerKey],
  );

  const summary = useMemo(() => {
    const n = filtered.length || 1;
    const mean = filtered.reduce((a, s) => a + s.scorePercent, 0) / n;
    const pass = filtered.filter((s) => s.scorePercent >= 33).length;
    const absent = filtered.filter((s) => s.unansweredCount > TOTAL_QUESTIONS * 0.6).length;
    return {
      mean: Math.round(mean * 10) / 10,
      pass,
      passRate: Math.round((pass / n) * 100),
      absent,
      top: filtered.length ? Math.max(...filtered.map((s) => s.scorePercent)) : 0,
    };
  }, [filtered]);

  const bands = useMemo(
    () =>
      [
        { label: "90–100 · A1/A2", min: 90, max: 101, tone: "good" },
        { label: "70–89 · B1/B2", min: 70, max: 90, tone: "accent" },
        { label: "50–69 · C1/C2", min: 50, max: 70, tone: "warn" },
        { label: "33–49 · D", min: 33, max: 50, tone: "warn" },
        { label: "0–32 · E", min: -1, max: 33, tone: "bad" },
      ].map((b) => ({
        ...b,
        count: filtered.filter((s) => s.scorePercent >= b.min && s.scorePercent < b.max).length,
      })),
    [filtered],
  );

  const hardest = useMemo(
    () => [...analysis].sort((a, b) => a.accuracy - b.accuracy).slice(0, 8),
    [analysis],
  );

  /* ------------------------------ exports ------------------------------- */
  const csvUrl = (mode: string) =>
    `/api/export/csv?mode=${mode}&class=${encodeURIComponent(cls === "all" ? "all" : cls)}`;

  const summaryText = useCallback(() => {
    const lines = [
      `OMR Scan Pro — ${answerKey?.examTitle ?? "Class result"}`,
      `Sheet ${answerKey?.sheetCode ?? ""} · ${filtered.length} sheets · mean ${summary.mean}% · pass ${summary.passRate}%`,
      `Top scorer ${summary.top}% · absent/blank ${summary.absent}`,
      "",
      ...filtered
        .slice(0, 40)
        .map(
          (s) =>
            `${s.rollNumber} ${s.studentName || "-"} (${s.className}) — ${s.correctCount}/100 · ${s.scorePercent}% · ${gradeFromPercent(s.scorePercent).grade}`,
        ),
    ];
    return lines.join("\n");
  }, [filtered, answerKey, summary]);

  async function exportPdf() {
    const [{ jsPDF }, autoTableMod] = await Promise.all([
      import("jspdf"),
      import("jspdf-autotable"),
    ]);
    const autoTable = autoTableMod.default;
    const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
    doc.setFontSize(15);
    doc.text("OMR Scan Pro — Class Result & Rankings", 40, 42);
    doc.setFontSize(9);
    doc.setTextColor(90);
    doc.text(
      `${answerKey?.examTitle ?? "Exam"} · sheet ${answerKey?.sheetCode ?? ""} · ${filtered.length} sheets · generated ${new Date().toLocaleString()}`,
      40,
      58,
    );
    autoTable(doc, {
      startY: 72,
      head: [["Rank", "Award", "Roll", "Name", "Class", "C", "W", "Blank", "Score", "%", "Grade", "Status"]],
      body: [...filtered]
        .sort((a, b) => (a.rank || 999) - (b.rank || 999))
        .map((s) => [
          s.rank ? `#${s.rank}` : "-",
          s.award || "",
          s.rollNumber,
          s.studentName || "-",
          s.className,
          s.correctCount,
          s.wrongCount,
          s.unansweredCount,
          `${s.score}`,
          `${s.scorePercent}`,
          s.grade || gradeFromPercent(s.scorePercent).grade,
          s.status,
        ]),
      styles: { fontSize: 7.5, cellPadding: 3 },
      headStyles: { fillColor: [12, 17, 25], textColor: [230, 237, 247] },
      alternateRowStyles: { fillColor: [245, 247, 250] },
    });

    const lastY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 400;
    const podium = [...filtered].filter((s) => s.rank >= 1 && s.rank <= 3)
      .sort((a, b) => a.rank - b.rank);
    if (podium.length) {
      doc.setFontSize(11);
      doc.setTextColor(20);
      doc.text("🏆 Awards", 40, lastY + 18);
      doc.setFontSize(9);
      autoTable(doc, {
        startY: lastY + 24,
        head: [["Award", "Rank", "Roll", "Student", "Class", "Score %", "Grade"]],
        body: podium.map((s) => [
          s.award,
          `#${s.rank}`,
          s.rollNumber,
          s.studentName || "-",
          s.className,
          `${s.scorePercent}`,
          s.grade || gradeFromPercent(s.scorePercent).grade,
        ]),
        styles: { fontSize: 8, cellPadding: 3 },
        headStyles: { fillColor: [120, 90, 10], textColor: [255, 255, 255] },
      });
    }

    doc.addPage();
    doc.setFontSize(13);
    doc.setTextColor(20);
    doc.text("Question-wise analysis", 40, 42);
    autoTable(doc, {
      startY: 56,
      head: [["Q", "Key", "Attempted", "Correct", "Accuracy %", "A", "B", "C", "D", "Difficulty"]],
      body: analysis.map((a) => [
        a.q,
        a.key,
        a.attempted,
        a.correct,
        a.accuracy,
        ...a.distribution,
        a.difficulty,
      ]),
      styles: { fontSize: 7, cellPadding: 2.4 },
      headStyles: { fillColor: [12, 17, 25], textColor: [230, 237, 247] },
    });
    doc.save(`omr-class-results-${new Date().toISOString().slice(0, 10)}.pdf`);
  }

  async function sharePdfOrCsv(kind: "pdf" | "csv") {
    try {
      if (kind === "csv") {
        const res = await fetch(csvUrl("summary"));
        const blob = await res.blob();
        await shareBlob(new File([blob], `omr-class-results.csv`, { type: "text/csv" }));
      } else {
        await exportPdf();
      }
    } catch {
      window.open(csvUrl("summary"), "_blank");
    }
  }

  async function shareBlob(file: File) {
    const nav = navigator as Navigator & {
      canShare?: (d: { files: File[] }) => boolean;
      share?: (d: { files: File[]; title: string; text: string }) => Promise<void>;
    };
    if (nav.canShare?.({ files: [file] }) && nav.share) {
      await nav.share({ files: [file], title: "OMR class result", text: summaryText() });
      return;
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
    URL.revokeObjectURL(url);
    window.open(`https://wa.me/?text=${encodeURIComponent(summaryText())}`, "_blank");
  }

  /* -------------------------------- sync -------------------------------- */
  const pending = db?.queue.length ?? 0;

  async function syncNow() {
    if (!db) return;
    setSyncing(true);
    setSyncMsg(null);
    const records = db.queue.map((q) => ({
      op: q.op,
      entityId: q.entityId,
      payload: q.payload,
    }));
    if (!records.length) {
      setSyncMsg({ kind: "ok", text: "Queue is empty — the device database is already in sync." });
      setSyncing(false);
      return;
    }
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: db.deviceId,
          deviceLabel: db.deviceLabel,
          records,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        accepted: number;
        rejected: number;
        syncedAt: string;
        history: typeof history;
      };
      const next = loadDB();
      next.queue = [];
      next.lastSyncAt = data.syncedAt;
      next.lastSyncResult = `${data.accepted} accepted · ${data.rejected} rejected`;
      next.scans = next.scans.map((s) =>
        records.some((r) => r.entityId === s.id) ? { ...s, status: "synced" as const } : s,
      );
      saveDB(next);
      setDb(next);
      setHistory(data.history ?? []);
      setSyncMsg({
        kind: data.rejected ? "bad" : "ok",
        text: `Pushed ${data.accepted} record(s) to the cloud · ${data.rejected} rejected`,
      });
    } catch (err) {
      setSyncMsg({
        kind: "bad",
        text: `Offline — ${records.length} record(s) stay in the device queue (${err instanceof Error ? err.message : err})`,
      });
    }
    setSyncing(false);
  }

  function queueAllLocal() {
    if (!db) return;
    const next = { ...db, queue: [...db.queue] };
    for (const s of next.scans) {
      if (!next.queue.some((q) => q.entityId === s.id)) {
        next.queue.push({
          id: s.id,
          op: "upsert_scan",
          entityId: s.id,
          payload: s,
          createdAt: new Date().toISOString(),
          attempts: 0,
        });
      }
    }
    saveDB(next);
    setDb(next);
    setSyncMsg({ kind: "ok", text: `Queued ${next.queue.length} local record(s) for upload` });
  }

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search roll number or name…"
            className="w-56 rounded-lg border border-line bg-ink px-3 py-2 text-[12.5px] text-chalk outline-none focus:border-accent/60"
          />
          <select
            value={cls}
            onChange={(e) => setCls(e.target.value)}
            className="hud rounded-lg border border-line bg-ink px-2.5 py-2 text-[12px] text-chalk outline-none focus:border-accent/60"
          >
            <option value="all">all classes</option>
            {classes.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="hud rounded-lg border border-line bg-ink px-2.5 py-2 text-[12px] text-chalk outline-none focus:border-accent/60"
          >
            <option value="all">any status</option>
            <option value="draft">draft</option>
            <option value="verified">verified</option>
            <option value="synced">synced</option>
          </select>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            className="hud rounded-lg border border-line bg-ink px-2.5 py-2 text-[12px] text-chalk outline-none focus:border-accent/60"
          >
            <option value="roll">sort: roll</option>
            <option value="score">sort: score</option>
            <option value="recent">sort: recent</option>
          </select>
          <div className="hud ml-auto flex items-center gap-2 text-[10.5px] text-mist">
            <span>{filtered.length} sheets</span>
            <span>·</span>
            <span>mean {summary.mean}%</span>
            <span>·</span>
            <span>pass {summary.passRate}%</span>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)]">
        <div className="space-y-4">
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-[12.5px]">
                <thead className="hud border-b border-line text-[10px] uppercase tracking-wider text-mist">
                  <tr>
                    <th className="px-3 py-2.5">rank</th>
                    <th className="px-3 py-2.5">roll</th>
                    <th className="px-3 py-2.5">student</th>
                    <th className="px-3 py-2.5">class</th>
                    <th className="px-3 py-2.5 text-right">c/w/blank</th>
                    <th className="px-3 py-2.5 text-right">score</th>
                    <th className="px-3 py-2.5 w-40">%</th>
                    <th className="px-3 py-2.5">grade</th>
                    <th className="px-3 py-2.5">status</th>
                    <th className="px-3 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((s) => {
                    const g = gradeFromPercent(s.scorePercent);
                    return (
                      <tr
                        key={s.id}
                        className="border-b border-line/60 transition last:border-0 hover:bg-white/3"
                      >
                        <td className="px-3 py-2">
                          <span
                            className={`hud text-[11px] ${s.rank <= 3 ? "font-bold text-warn" : "text-mist"}`}
                          >
                            {s.rank > 0 ? s.award || `#${s.rank}` : "—"}
                          </span>
                        </td>
                        <td className="hud px-3 py-2 text-chalk">{s.rollNumber}</td>
                        <td className="px-3 py-2 text-chalk/85">{s.studentName || "—"}</td>
                        <td className="hud px-3 py-2 text-mist">{s.className}</td>
                        <td className="hud px-3 py-2 text-right text-mist">
                          <span className="text-good">{s.correctCount}</span>/
                          <span className="text-bad">{s.wrongCount}</span>/
                          <span className="text-warn">{s.unansweredCount}</span>
                        </td>
                        <td className="hud px-3 py-2 text-right text-chalk">
                          {s.score}
                          <span className="text-mist/60">/{TOTAL_QUESTIONS}</span>
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            <Bar
                              value={s.scorePercent}
                              tone={s.scorePercent >= 70 ? "good" : s.scorePercent >= 33 ? "warn" : "bad"}
                            />
                            <span className="hud w-10 shrink-0 text-right text-[11px] text-chalk">
                              {s.scorePercent}
                            </span>
                          </div>
                        </td>
                        <td className="hud px-3 py-2 text-mist">{g.grade}</td>
                        <td className="px-3 py-2">
                          <Badge tone={s.status === "draft" ? "warn" : s.status === "synced" ? "accent" : "good"}>
                            {s.status}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Link
                            href={`/verify/${s.id}`}
                            className="hud rounded-md border border-line bg-panel px-2 py-1 text-[10.5px] text-mist transition hover:border-accent/40 hover:text-accent"
                          >
                            open
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                  {!filtered.length && (
                    <tr>
                      <td colSpan={10} className="px-3 py-8 text-center text-[12.5px] text-mist">
                        No sheets match this filter.{" "}
                        <Link href="/scan" className="text-accent underline">
                          Scan one now
                        </Link>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {answerKey && (
            <div className="card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[13px] font-semibold text-chalk">
                  Question-wise accuracy ({filtered.length} sheets)
                </h3>
                <div className="hud flex items-center gap-2 text-[10px] text-mist">
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-sm bg-bad" /> hard
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-sm bg-warn" /> medium
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-sm bg-good" /> easy
                  </span>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-[repeat(25,minmax(0,1fr))] gap-[3px]">
                {analysis.map((a) => (
                  <div
                    key={a.q}
                    title={`Q${a.q} · key ${a.key} · ${a.accuracy}% correct · A${a.distribution[0]} B${a.distribution[1]} C${a.distribution[2]} D${a.distribution[3]} · blank ${a.blank}`}
                    className={`group relative h-8 rounded-[3px] ${
                      a.difficulty === "easy"
                        ? "bg-good/70"
                        : a.difficulty === "medium"
                          ? "bg-warn/70"
                          : "bg-bad/70"
                    }`}
                  >
                    <span className="hud absolute inset-0 grid place-items-center text-[8.5px] text-ink/70">
                      {a.q}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg border border-line bg-panel p-3">
                  <div className="hud text-[10px] uppercase tracking-wider text-mist">
                    hardest questions
                  </div>
                  <ul className="mt-1.5 space-y-1">
                    {hardest.map((a) => (
                      <li key={a.q} className="flex items-center gap-2 text-[11.5px]">
                        <span className="hud w-10 text-mist">Q{a.q}</span>
                        <span className="hud w-8 text-chalk">key {a.key}</span>
                        <span className="flex-1">
                          <Bar value={a.accuracy} tone={a.accuracy >= 40 ? "warn" : "bad"} />
                        </span>
                        <span className="hud w-12 text-right text-mist">{a.accuracy}%</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-lg border border-line bg-panel p-3">
                  <div className="hud text-[10px] uppercase tracking-wider text-mist">
                    score bands
                  </div>
                  <ul className="mt-1.5 space-y-1.5">
                    {bands.map((b) => (
                      <li key={b.label} className="flex items-center gap-2 text-[11.5px]">
                        <span className="hud w-28 shrink-0 text-mist">{b.label}</span>
                        <span className="flex-1">
                          <Bar
                            value={filtered.length ? (b.count / filtered.length) * 100 : 0}
                            tone={b.tone}
                          />
                        </span>
                        <span className="hud w-6 text-right text-chalk">{b.count}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="space-y-4">
          <div className="card p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-semibold text-chalk">🏆 Leaderboard</h3>
              <span className="hud text-[10px] text-mist">ties share a rank</span>
            </div>
            <ul className="mt-2 space-y-1">
              {leaderboard.map((e) => (
                <li key={e.id}>
                  <Link
                    href={`/verify/${e.id}`}
                    className="flex items-center gap-2 rounded-lg border border-line/70 bg-panel px-2.5 py-1.5 transition hover:border-accent/40"
                  >
                    <span className={`hud w-16 shrink-0 text-[11px] ${e.rank <= 3 ? "text-warn" : "text-mist"}`}>
                      {e.award}
                    </span>
                    <span className="hud w-16 shrink-0 truncate text-chalk">{e.rollNumber}</span>
                    <span className="min-w-0 flex-1 truncate text-[11.5px] text-mist">
                      {e.studentName || "—"} · {e.className}
                    </span>
                    <span className="hud text-[11px] text-accent">{e.scorePercent}%</span>
                    <span className="hud hidden w-8 text-right text-[10px] text-mist sm:block">
                      {e.grade}
                    </span>
                  </Link>
                </li>
              ))}
              {!leaderboard.length && (
                <li className="text-[12px] text-mist">No verified sheets yet.</li>
              )}
            </ul>
          </div>

          <div className="card p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-semibold text-chalk">Export &amp; share</h3>
              {sheetsCfg && (
                <Badge tone={sheetsCfg.configured ? "good" : "warn"}>
                  sheets {sheetsCfg.configured ? "linked" : "not linked"}
                </Badge>
              )}
            </div>
            <p className="mt-1 text-[12px] text-mist">
              Generated on the device, shared straight to WhatsApp / Mail / Drive — the same
              flow as <span className="hud text-accent">share_plus</span> in Flutter.
            </p>
            <div className="mt-3 grid gap-2">
              <a
                href={csvUrl("summary")}
                className="rounded-lg border border-line bg-panel px-3 py-2 text-[12.5px] text-chalk transition hover:border-accent/40"
              >
                ⬇ CSV · class summary
              </a>
              <a
                href={csvUrl("detailed")}
                className="rounded-lg border border-line bg-panel px-3 py-2 text-[12.5px] text-chalk transition hover:border-accent/40"
              >
                ⬇ CSV · all 100 responses per student
              </a>
              <a
                href={csvUrl("analysis")}
                className="rounded-lg border border-line bg-panel px-3 py-2 text-[12.5px] text-chalk transition hover:border-accent/40"
              >
                ⬇ CSV · question-wise analysis
              </a>
              <button
                onClick={() => void exportPdf()}
                className="rounded-lg bg-accent px-3 py-2 text-[12.5px] font-semibold text-ink transition hover:bg-accent-2"
              >
                ⬇ PDF report (results + rankings + analysis)
              </button>
              <button
                onClick={() => void syncToSheets()}
                disabled={sheetsBusy}
                className="rounded-lg border border-good/40 bg-good/10 px-3 py-2 text-[12.5px] font-medium text-good transition hover:bg-good/20 disabled:opacity-50"
              >
                {sheetsBusy ? "Syncing…" : "☁ Sync to Google Sheets"}
              </button>
              {sheetsMsg && (
                <div
                  className={`col-span-full rounded-lg border px-3 py-2 text-[11.5px] ${
                    sheetsMsg.kind === "ok"
                      ? "border-good/40 bg-good/10 text-good"
                      : "border-bad/40 bg-bad/10 text-bad"
                  }`}
                >
                  {sheetsMsg.text}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() =>
                    window.open(
                      `https://wa.me/?text=${encodeURIComponent(summaryText())}`,
                      "_blank",
                    )
                  }
                  className="rounded-lg border border-good/35 bg-good/10 px-3 py-2 text-[12px] font-medium text-good transition hover:bg-good/20"
                >
                  WhatsApp
                </button>
                <button
                  onClick={() => {
                    window.location.href = `mailto:?subject=${encodeURIComponent(
                      `OMR result — ${answerKey?.examTitle ?? "class"}`,
                    )}&body=${encodeURIComponent(summaryText())}`;
                  }}
                  className="rounded-lg border border-line bg-panel px-3 py-2 text-[12px] text-mist transition hover:text-chalk"
                >
                  Email
                </button>
              </div>
              <button
                onClick={() => void sharePdfOrCsv("csv")}
                className="rounded-lg border border-line bg-panel px-3 py-2 text-[12px] text-mist transition hover:text-chalk"
              >
                System share sheet (CSV)
              </button>
            </div>
          </div>

          <div id="sync" className="card p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-semibold text-chalk">Offline → cloud sync</h3>
              <Badge tone={pending ? "warn" : "good"}>{pending} queued</Badge>
            </div>
            <p className="hud mt-1 text-[10.5px] text-mist">
              device {db?.deviceId.slice(0, 8) ?? "…"} · {db?.deviceLabel ?? "loading…"} ·
              local scans {db?.scans.length ?? 0}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                onClick={() => void syncNow()}
                disabled={syncing}
                className="rounded-lg bg-accent px-3.5 py-2 text-[12.5px] font-semibold text-ink transition hover:bg-accent-2 disabled:opacity-50"
              >
                {syncing ? "Syncing…" : "Sync to cloud"}
              </button>
              <button
                onClick={queueAllLocal}
                className="rounded-lg border border-line bg-panel px-3 py-2 text-[12px] text-mist transition hover:text-chalk"
              >
                Queue all local scans
              </button>
            </div>
            {syncMsg && (
              <div
                className={`mt-3 rounded-lg border px-3 py-2 text-[12px] ${
                  syncMsg.kind === "ok"
                    ? "border-good/40 bg-good/10 text-good"
                    : "border-bad/40 bg-bad/10 text-bad"
                }`}
              >
                {syncMsg.text}
              </div>
            )}
            {db?.lastSyncAt && (
              <div className="hud mt-2 text-[10.5px] text-mist">
                last sync {new Date(db.lastSyncAt).toLocaleString()} · {db.lastSyncResult}
              </div>
            )}
            {history.length > 0 && (
              <div className="mt-3 border-t border-line pt-3">
                <div className="hud text-[10px] uppercase tracking-wider text-mist">
                  server sync log
                </div>
                <ul className="mt-1.5 space-y-1">
                  {history.slice(0, 5).map((h) => (
                    <li key={h.id} className="hud flex items-center gap-2 text-[10.5px] text-mist">
                      <span className={h.status === "ok" ? "text-good" : "text-warn"}>
                        {h.status}
                      </span>
                      <span className="truncate">{h.deviceLabel ?? h.id.slice(0, 8)}</span>
                      <span className="ml-auto">
                        {h.recordsAccepted}/{h.recordsPushed}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
