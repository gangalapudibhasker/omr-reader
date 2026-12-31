"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { OPTION_LABELS, TOTAL_QUESTIONS } from "@/lib/omr/layout";
import { gradeFromPercent, scoreSheet } from "@/lib/scoring";
import { renderSheet } from "@/lib/omr/renderSheet";
import { Badge } from "@/components/ui";

export type VerifyScan = {
  id: string;
  rollNumber: string;
  studentName: string;
  className: string;
  answers: string;
  fillMatrix: number[][] | null;
  status: string;
  captureMode: string;
  avgConfidence: number;
  detectionQuality: number;
  processingMs: number;
  deviceInfo: string | null;
  capturedAt: string;
  teacherNotes: string | null;
  score: number;
  scorePercent: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  ambiguousCount: number;
};

type Props = {
  scan: VerifyScan;
  answerKey: { answers: string; name: string; examTitle: string } | null;
  neighbours: { prev: string | null; next: string | null };
  rankInfo?: { rank: number; of: number; award: string } | null;
};

type Filter = "all" | "review" | "blank" | "multiple" | "wrong";

export function VerificationBoard({ scan, answerKey, neighbours, rankInfo }: Props) {
  const router = useRouter();
  const [answers, setAnswers] = useState(scan.answers);
  const [roll, setRoll] = useState(scan.rollNumber);
  const [studentName, setStudentName] = useState(scan.studentName);
  const [className, setClassName] = useState(scan.className);
  const [notes, setNotes] = useState(scan.teacherNotes ?? "");
  const [filter, setFilter] = useState<Filter>("all");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "bad"; text: string } | null>(null);
  const [status, setStatus] = useState(scan.status);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const dirty =
    answers !== scan.answers ||
    roll !== scan.rollNumber ||
    studentName !== scan.studentName ||
    className !== scan.className ||
    notes !== (scan.teacherNotes ?? "");

  const score = useMemo(
    () => (answerKey ? scoreSheet(answers, answerKey.answers) : null),
    [answers, answerKey],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const W = 560;
    canvas.width = W;
    canvas.height = Math.round(W / (1240 / 1754));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    // reproduce what the camera saw using the stored per-bubble fill ratios,
    // forcing the teacher's corrections to render as filled
    const fills =
      scan.fillMatrix ??
      Array.from({ length: TOTAL_QUESTIONS }, () => [0.08, 0.08, 0.08, 0.08]);
    const merged = answers.split("").map((a, i) => {
      const base = fills[i] ?? [0.08, 0.08, 0.08, 0.08];
      if (a === "-" || a === "*") return base;
      const idx = OPTION_LABELS.indexOf(a as (typeof OPTION_LABELS)[number]);
      return base.map((v, o) => (o === idx ? Math.max(v, 0.78) : Math.min(v, 0.16)));
    });
    renderSheet(ctx, W, {
      fills: merged,
      fillThreshold: 0.34,
      rollNumber: roll,
      studentName,
      className,
      compact: true,
    });
  }, [answers, roll, studentName, className, scan.fillMatrix]);

  const flaggedAt = (i: number) => {
    const fill = scan.fillMatrix?.[i];
    const a = answers[i];
    if (a === "*") return "multiple" as const;
    if (a === "-") return "blank" as const;
    if (fill) {
      const max = Math.max(...fill);
      if (max > 0.2 && max < 0.42) return "light" as const;
    }
    return null;
  };

  const visible = useMemo(() => {
    const out: number[] = [];
    for (let i = 0; i < TOTAL_QUESTIONS; i++) {
      const a = answers[i];
      const flag = flaggedAt(i);
      if (filter === "all") out.push(i);
      else if (filter === "review" && (flag || (answerKey && a !== answerKey.answers[i]))) out.push(i);
      else if (filter === "blank" && a === "-") out.push(i);
      else if (filter === "multiple" && a === "*") out.push(i);
      else if (filter === "wrong" && answerKey && a !== "-" && a !== answerKey.answers[i]) out.push(i);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers, filter, answerKey, scan.fillMatrix]);

  const setAt = (i: number, v: string) => {
    setAnswers((prev) => prev.slice(0, i) + v + prev.slice(i + 1));
  };

  async function patch(extra: Record<string, unknown> = {}, then?: () => void) {
    setBusy(true);
    setToast(null);
    try {
      const res = await fetch(`/api/scans/${scan.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          answers,
          rollNumber: roll,
          studentName,
          className,
          teacherNotes: notes,
          ...extra,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setToast({ kind: "ok", text: "Corrections saved to the cloud copy" });
      then?.();
    } catch (err) {
      setToast({
        kind: "bad",
        text: `Save failed (${err instanceof Error ? err.message : err}) — the change stays in the device queue`,
      });
    }
    setBusy(false);
  }

  async function verify() {
    setBusy(true);
    setToast(null);
    try {
      const save = await fetch(`/api/scans/${scan.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          answers,
          rollNumber: roll,
          studentName,
          className,
          teacherNotes: notes,
        }),
      });
      if (!save.ok) throw new Error(`save HTTP ${save.status}`);
      const res = await fetch(`/api/scans/${scan.id}/verify`, { method: "POST" });
      if (!res.ok) throw new Error(`verify HTTP ${res.status}`);
      const data = (await res.json()) as {
        scan: { scorePercent: number; correctCount: number; status: string };
      };
      setStatus(data.scan.status);
      setToast({
        kind: "ok",
        text: `Verified · ${data.scan.correctCount}/100 correct · ${data.scan.scorePercent}%`,
      });
      router.refresh();
    } catch (err) {
      setToast({ kind: "bad", text: `Verification failed · ${err instanceof Error ? err.message : err}` });
    }
    setBusy(false);
  }

  async function remove() {
    if (!window.confirm("Delete this scanned sheet? This cannot be undone.")) return;
    setBusy(true);
    await fetch(`/api/scans/${scan.id}`, { method: "DELETE" });
    router.push("/results");
  }

  const grade = score ? gradeFromPercent(score.scorePercent) : null;
  const counts = {
    blank: answers.split("").filter((c) => c === "-").length,
    multiple: answers.split("").filter((c) => c === "*").length,
  };

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="hud flex items-center gap-2 text-[10.5px] text-mist">
              <span>{scan.capturedAt}</span>
              <span>·</span>
              <span>{scan.captureMode}</span>
              <span>·</span>
              <span>{scan.processingMs} ms on device</span>
              <span>·</span>
              <span>quality {(scan.detectionQuality * 100).toFixed(0)}%</span>
              <span>·</span>
              <span>confidence {(scan.avgConfidence * 100).toFixed(0)}%</span>
            </div>
            <h2 className="mt-1 text-lg font-semibold text-chalk">
              {roll || "Unassigned roll"}{" "}
              <span className="text-mist">· {studentName || "no name captured"}</span>
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <Badge tone={status === "draft" ? "warn" : "good"}>{status}</Badge>
              {rankInfo && (
                <Badge tone={rankInfo.rank <= 3 ? "warn" : "accent"}>
                  {rankInfo.award} · rank {rankInfo.rank}/{rankInfo.of}
                </Badge>
              )}
              <Badge tone="mist">{className}</Badge>
              <Badge tone="accent">{answerKey?.name ?? "no key"}</Badge>
              {counts.blank > 0 && <Badge tone="warn">{counts.blank} blank</Badge>}
              {counts.multiple > 0 && <Badge tone="bad">{counts.multiple} double mark</Badge>}
              {dirty && <Badge tone="warn">unsaved edits</Badge>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {neighbours.prev && (
              <Link
                href={`/verify/${neighbours.prev}`}
                className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-mist transition hover:text-chalk"
              >
                ← prev
              </Link>
            )}
            {neighbours.next && (
              <Link
                href={`/verify/${neighbours.next}`}
                className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-mist transition hover:text-chalk"
              >
                next →
              </Link>
            )}
            <button
              onClick={() => patch()}
              disabled={busy || !dirty}
              className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-mist transition hover:text-chalk disabled:opacity-40"
            >
              Save corrections
            </button>
            <button
              onClick={verify}
              disabled={busy}
              className="rounded-lg bg-accent px-3.5 py-1.5 text-[12.5px] font-semibold text-ink transition hover:bg-accent-2 disabled:opacity-50"
            >
              {busy ? "Working…" : "Verify & score"}
            </button>
            <button
              onClick={remove}
              disabled={busy}
              className="rounded-lg border border-bad/30 bg-bad/8 px-3 py-1.5 text-[12px] text-bad transition hover:bg-bad/15"
            >
              Delete
            </button>
          </div>
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-4">
          <input
            value={roll}
            onChange={(e) => setRoll(e.target.value)}
            placeholder="Roll number"
            className="hud rounded-lg border border-line bg-ink px-3 py-2 text-[12.5px] text-chalk outline-none focus:border-accent/60"
          />
          <input
            value={studentName}
            onChange={(e) => setStudentName(e.target.value)}
            placeholder="Student name"
            className="rounded-lg border border-line bg-ink px-3 py-2 text-[12.5px] text-chalk outline-none focus:border-accent/60"
          />
          <input
            value={className}
            onChange={(e) => setClassName(e.target.value)}
            placeholder="Class"
            className="hud rounded-lg border border-line bg-ink px-3 py-2 text-[12.5px] text-chalk outline-none focus:border-accent/60"
          />
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Teacher note (optional)"
            className="rounded-lg border border-line bg-ink px-3 py-2 text-[12.5px] text-chalk outline-none focus:border-accent/60"
          />
        </div>

        {toast && (
          <div
            className={`mt-3 rounded-lg border px-3 py-2 text-[12px] ${
              toast.kind === "ok"
                ? "border-good/40 bg-good/10 text-good"
                : "border-bad/40 bg-bad/10 text-bad"
            }`}
          >
            {toast.text}
          </div>
        )}
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,330px)]">
        <div className="card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[13px] font-semibold text-chalk">
              Extracted answers · {visible.length} shown
            </h3>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ["all", `all ${TOTAL_QUESTIONS}`],
                  ["review", "needs review"],
                  ["blank", `blank ${counts.blank}`],
                  ["multiple", `double ${counts.multiple}`],
                  ["wrong", "wrong vs key"],
                ] as [Filter, string][]
              ).map(([f, label]) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`hud rounded-md border px-2 py-1 text-[10.5px] transition ${
                    filter === f
                      ? "border-accent/45 bg-accent/12 text-accent"
                      : "border-line bg-panel text-mist hover:text-chalk"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
            {visible.map((i) => {
              const a = answers[i];
              const k = answerKey?.answers[i];
              const fills = scan.fillMatrix?.[i] ?? [0, 0, 0, 0];
              const flag = flaggedAt(i);
              const state =
                a === "-"
                  ? "blank"
                  : a === "*"
                    ? "multiple"
                    : k && a !== k
                      ? "wrong"
                      : "right";
              const border =
                state === "right"
                  ? "border-good/30"
                  : state === "wrong"
                    ? "border-bad/35"
                    : state === "multiple"
                      ? "border-bad/45"
                      : "border-warn/35";
              return (
                <div
                  key={i}
                  className={`rounded-lg border bg-panel/60 px-2 py-1.5 ${border}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="hud text-[10px] text-mist">
                      Q{String(i + 1).padStart(3, "0")}
                    </span>
                    <span className="hud flex items-center gap-1.5 text-[9.5px]">
                      {flag && (
                        <span
                          className={
                            flag === "multiple" ? "text-bad" : flag === "light" ? "text-warn" : "text-mist"
                          }
                        >
                          {flag}
                        </span>
                      )}
                      {k && <span className="text-mist/70">key {k}</span>}
                    </span>
                  </div>
                  <div className="mt-1 grid grid-cols-4 gap-1">
                    {OPTION_LABELS.map((o, oi) => {
                      const active = a === o;
                      const fillPct = Math.min(100, Math.round((fills[oi] ?? 0) * 100));
                      return (
                        <button
                          key={o}
                          onClick={() => setAt(i, o)}
                          title={`measured fill ${(fills[oi] ?? 0).toFixed(2)}`}
                          className={`rounded px-0 py-1 text-[11.5px] font-semibold transition ${
                            active
                              ? "bg-accent text-ink"
                              : "bg-white/4 text-mist hover:bg-white/10 hover:text-chalk"
                          }`}
                        >
                          {o}
                          <span className="mt-0.5 block h-[3px] w-full overflow-hidden rounded-full bg-black/25">
                            <span
                              className={`block h-full ${active ? "bg-ink/60" : "bg-accent/70"}`}
                              style={{ width: `${fillPct}%` }}
                            />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-1 flex items-center justify-between">
                    <button
                      onClick={() => setAt(i, "-")}
                      className={`hud rounded px-1 text-[9.5px] transition ${
                        a === "-" ? "text-warn" : "text-mist/45 hover:text-warn"
                      }`}
                    >
                      mark blank
                    </button>
                    <button
                      onClick={() => setAt(i, "*")}
                      className={`hud rounded px-1 text-[9.5px] transition ${
                        a === "*" ? "text-bad" : "text-mist/45 hover:text-bad"
                      }`}
                    >
                      mark double
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-4">
          <div className="card p-4">
            <h3 className="text-[13px] font-semibold text-chalk">Live scoring</h3>
            {score ? (
              <>
                <div className="mt-2 flex items-end gap-2">
                  <span className="text-3xl font-semibold text-chalk">{score.correct}</span>
                  <span className="text-sm text-mist">/ {TOTAL_QUESTIONS} correct</span>
                  <span className="hud ml-auto text-lg text-accent">{score.scorePercent}%</span>
                </div>
                {grade && (
                  <div className="hud mt-1 text-[11px] text-mist">
                    grade {grade.grade} · {grade.remark} · score {score.score}/
                    {score.maxScore}
                  </div>
                )}
                <div className="mt-3 grid grid-cols-2 gap-2 text-[11.5px]">
                  <Row label="correct" value={score.correct} tone="text-good" />
                  <Row label="wrong" value={score.wrong} tone="text-bad" />
                  <Row label="unanswered" value={score.unanswered} tone="text-warn" />
                  <Row label="double marks" value={score.ambiguous} tone="text-bad" />
                </div>
              </>
            ) : (
              <p className="mt-2 text-[12px] text-mist">
                No answer key selected — set one on the Answer Key screen to score this sheet.
              </p>
            )}
          </div>

          <div className="card overflow-hidden">
            <div className="border-b border-line px-4 py-3">
              <h3 className="text-[13px] font-semibold text-chalk">Sheet reproduction</h3>
              <p className="hud mt-0.5 text-[10px] text-mist">
                re-rendered from the stored 400 fill ratios
              </p>
            </div>
            <div className="bg-white p-3">
              <canvas ref={canvasRef} className="mx-auto block h-auto w-full max-w-[280px]" />
            </div>
          </div>

          <div className="card p-4">
            <h3 className="text-[13px] font-semibold text-chalk">Device trace</h3>
            <dl className="mt-2 space-y-1.5 text-[11.5px]">
              <Trace k="scan id" v={scan.id} />
              <Trace k="device" v={scan.deviceInfo ?? "unknown"} />
              <Trace k="capture mode" v={scan.captureMode} />
              <Trace k="pipeline time" v={`${scan.processingMs} ms`} />
              <Trace k="corner quality" v={`${(scan.detectionQuality * 100).toFixed(0)}%`} />
              <Trace k="avg bubble confidence" v={`${(scan.avgConfidence * 100).toFixed(0)}%`} />
              <Trace k="captured" v={scan.capturedAt} />
            </dl>
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel px-2.5 py-1.5">
      <div className="hud text-[9.5px] uppercase tracking-wider text-mist">{label}</div>
      <div className={`mt-0.5 text-base font-semibold ${tone}`}>{value}</div>
    </div>
  );
}

function Trace({ k, v }: { k: string; v: string }) {
  return (
    <div className="grid grid-cols-[130px_minmax(0,1fr)] gap-2">
      <dt className="hud text-mist/75">{k}</dt>
      <dd className="hud break-all text-chalk/85">{v}</dd>
    </div>
  );
}
