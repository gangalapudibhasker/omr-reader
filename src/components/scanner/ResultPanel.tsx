"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { PipelineResult } from "@/lib/omr/pipeline";
import { imageDataToCanvas } from "@/lib/omr/pipeline";
import { drawReadOverlay } from "@/lib/omr/readSheet";
import { OPTION_LABELS, TOTAL_QUESTIONS } from "@/lib/omr/layout";
import { getLayout } from "@/lib/omr/layouts";
import { gradeFromPercent, scoreSheet } from "@/lib/scoring";
import {
  detectDeviceLabel,
  enqueue,
  loadDB,
  putLocalScan,
  type LocalScan,
} from "@/lib/offline";

type Props = {
  result: PipelineResult;
  keyAnswers: string | null;
  source: "camera" | "demo" | "upload";
  onRetake: () => void;
  onLog?: (line: string) => void;
};

export function ResultPanel({ result, keyAnswers, source, onRetake, onLog }: Props) {
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [answers, setAnswers] = useState(result.read.answers);
  const [rollNumber, setRollNumber] = useState("");
  const [studentName, setStudentName] = useState("");
  const [className, setClassName] = useState("10-A");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "warn" | "bad"; text: string } | null>(null);
  const layout = getLayout(result.layoutId);

  // auto-fill the roll number read from the bubble grid (APME sheets)
  useEffect(() => {
    if (result.read.roll) setRollNumber(result.read.roll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = result.warped.width;
    canvas.height = result.warped.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.putImageData(result.warped, 0, 0);
    drawReadOverlay(ctx, { ...result.read, answers }, canvas.width, canvas.height, layout);
  }, [result, answers, layout]);

  const score = useMemo(
    () => (keyAnswers ? scoreSheet(answers, keyAnswers) : null),
    [answers, keyAnswers],
  );

  const flagged = result.read.questions.filter(
    (q) => q.flag !== "ok" || q.confidence < 0.7,
  );

  const setAnswer = (i: number, value: string) => {
    setAnswers((prev) => prev.slice(0, i) + value + prev.slice(i + 1));
  };

  const cycle = (i: number) => {
    const current = answers[i];
    const order = ["A", "B", "C", "D", "-"];
    const next = order[(order.indexOf(current) + 1) % order.length];
    setAnswer(i, next);
  };

  async function save() {
    setSaving(true);
    setMessage(null);
    const deviceInfo = detectDeviceLabel();
    const payload = {
      rollNumber: rollNumber.trim() || `SCAN-${Date.now().toString().slice(-5)}`,
      studentName: studentName.trim(),
      className,
      answers,
      fillMatrix: result.read.fillMatrix,
      correctCount: score?.correct ?? 0,
      wrongCount: score?.wrong ?? 0,
      unansweredCount: score?.unanswered ?? 0,
      ambiguousCount: score?.ambiguous ?? 0,
      score: score?.score ?? 0,
      scorePercent: score?.scorePercent ?? 0,
      avgConfidence: result.read.stats.avgConfidence,
      detectionQuality: result.detectionQuality,
      status: "draft",
      captureMode: source === "upload" ? "upload" : source === "demo" ? "demo" : "camera",
      deviceInfo: `${deviceInfo} · torch ${source === "camera" ? "see log" : "n/a"}`,
      processingMs: Math.round(result.totalMs),
      capturedAt: new Date().toISOString(),
    };

    try {
      const res = await fetch("/api/scans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { scan: { id: string } };
      const db = loadDB();
      const local: LocalScan = {
        id: data.scan.id,
        ...payload,
        status: "draft",
        captureMode: payload.captureMode as LocalScan["captureMode"],
        createdAt: new Date().toISOString(),
      };
      db.scans.unshift(local);
      db.scans = db.scans.slice(0, 40);
      // cloud write succeeded -> nothing left in the offline queue
      db.queue = db.queue.filter((q) => q.entityId !== local.id);
      putLocalScan(db, local);
      onLog?.(`CLOUD WRITE OK · scan ${data.scan.id.slice(0, 8)}`);
      router.push(`/verify/${data.scan.id}`);
    } catch (err) {
      const db = loadDB();
      const localId = crypto.randomUUID();
      const local: LocalScan = {
        id: localId,
        ...payload,
        status: "draft",
        captureMode: payload.captureMode as LocalScan["captureMode"],
        createdAt: new Date().toISOString(),
      };
      putLocalScan(db, local);
      enqueue(db, "upsert_scan", localId, payload);
      db.lastSyncResult = `offline save · ${err instanceof Error ? err.message : "error"}`;
      putLocalScan(db, local);
      setMessage({
        kind: "warn",
        text: `No cloud connection — sheet saved to the on-device database and queued for sync (${db.queue.length} pending).`,
      });
      onLog?.(`OFFLINE SAVE · queued ${localId.slice(0, 8)}`);
      setSaving(false);
    }
  }

  const grade = score ? gradeFromPercent(score.scorePercent) : null;

  return (
    <div className="card rise overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold text-chalk">On-device read complete</h3>
          <p className="hud mt-0.5 text-[10.5px] text-mist">
            {result.capture.width}×{result.capture.height} capture → {result.outWidth}×
            {result.outHeight} rectified · {result.totalMs.toFixed(0)} ms total ·{" "}
            {source.toUpperCase()}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onRetake}
            className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-mist transition hover:text-chalk"
          >
            Retake
          </button>
          <button
            onClick={save}
            disabled={saving}
            className="rounded-lg bg-accent px-3.5 py-1.5 text-[12.5px] font-semibold text-ink transition hover:bg-accent-2 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save & verify →"}
          </button>
        </div>
      </div>

      <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        <div>
          <div className="overflow-hidden rounded-xl border border-line bg-white">
            <canvas ref={canvasRef} className="block h-auto w-full" />
          </div>
          <div className="hud mt-2 flex flex-wrap items-center gap-2 text-[10px] text-mist">
            {result.read.roll && (
              <span className="rounded-md border border-accent/40 bg-accent/10 px-1.5 py-0.5 text-accent">
                roll read from bubbles: {result.read.roll}
              </span>
            )}
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-good" /> filled
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-warn" /> light mark
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-bad" /> double mark
            </span>
            <span className="ml-auto">otsu {result.otsu}</span>
          </div>

          <div className="mt-3 space-y-1.5">
            {result.timings.map((t, i) => (
              <div key={i} className="flex items-start gap-2 text-[11px]">
                <span className="hud mt-[1px] w-5 shrink-0 text-mist/60">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-chalk/90">{t.label}</span>
                  <span className="hud block text-[10px] text-mist/75">{t.detail}</span>
                </span>
                <span className="hud shrink-0 text-accent/90">
                  {t.ms > 0 ? `${t.ms.toFixed(0)}ms` : "—"}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="min-w-0">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Filled" value={String(result.read.stats.filled)} tone="good" />
            <Stat label="Blank" value={String(result.read.stats.blank)} tone="mist" />
            <Stat
              label="Double mark"
              value={String(result.read.stats.multiple)}
              tone={result.read.stats.multiple ? "bad" : "mist"}
            />
            <Stat
              label="Avg confidence"
              value={`${Math.round(result.read.stats.avgConfidence * 100)}%`}
              tone="accent"
            />
          </div>

          {score && (
            <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-panel px-3.5 py-3">
              <div>
                <div className="hud text-[10px] text-mist">live score vs master key</div>
                <div className="mt-0.5 flex items-baseline gap-2">
                  <span className="text-2xl font-semibold text-chalk">
                    {score.correct}
                    <span className="text-sm text-mist">/{TOTAL_QUESTIONS}</span>
                  </span>
                  <span className="hud text-sm text-accent">{score.scorePercent}%</span>
                  {grade && (
                    <span className="hud rounded border border-line bg-ink px-1.5 py-0.5 text-[10px] text-mist">
                      {grade.grade} · {grade.remark}
                    </span>
                  )}
                </div>
              </div>
              <div className="hud ml-auto flex gap-3 text-[10.5px] text-mist">
                <span>
                  wrong <span className="text-bad">{score.wrong}</span>
                </span>
                <span>
                  blank <span className="text-warn">{score.unanswered}</span>
                </span>
                <span>
                  threshold <span className="text-chalk">{result.read.threshold}</span>
                </span>
              </div>
            </div>
          )}

          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <Field label="Roll number">
              <input
                value={rollNumber}
                onChange={(e) => setRollNumber(e.target.value)}
                placeholder="10A-14"
                className="hud w-full rounded-lg border border-line bg-ink px-2.5 py-1.5 text-[12px] text-chalk outline-none focus:border-accent/60"
              />
            </Field>
            <Field label="Student name">
              <input
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                placeholder="optional"
                className="w-full rounded-lg border border-line bg-ink px-2.5 py-1.5 text-[12px] text-chalk outline-none focus:border-accent/60"
              />
            </Field>
            <Field label="Class / section">
              <input
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                className="hud w-full rounded-lg border border-line bg-ink px-2.5 py-1.5 text-[12px] text-chalk outline-none focus:border-accent/60"
              />
            </Field>
          </div>

          <div className="mt-4">
            <div className="flex items-center justify-between">
              <h4 className="text-[12.5px] font-semibold text-chalk">
                Extracted answers — tap a cell to correct before saving
              </h4>
              <span className="hud text-[10px] text-mist">
                {flagged.length} flagged for review
              </span>
            </div>
            <div className="mt-2 grid grid-cols-10 gap-1 sm:grid-cols-[repeat(20,minmax(0,1fr))]">
              {Array.from({ length: TOTAL_QUESTIONS }, (_, i) => {
                const q = result.read.questions[i];
                const a = answers[i];
                const tone =
                  a === "-"
                    ? "border-line bg-panel text-mist"
                    : a === "*"
                      ? "border-bad/50 bg-bad/15 text-bad"
                      : q.flag === "light" && a === q.answer
                        ? "border-warn/50 bg-warn/12 text-warn"
                        : "border-good/40 bg-good/12 text-good";
                return (
                  <button
                    key={i}
                    onClick={() => cycle(i)}
                    title={`Q${i + 1} · fills ${q.fills.map((f) => f.toFixed(2)).join(" / ")}`}
                    className={`group relative rounded-md border px-0.5 py-1 text-center transition hover:border-accent/60 ${tone}`}
                  >
                    <span className="hud block text-[8px] leading-none opacity-60">
                      {i + 1}
                    </span>
                    <span className="block text-[12px] font-semibold leading-tight">
                      {a}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="hud mt-2 flex flex-wrap gap-3 text-[10px] text-mist">
              {OPTION_LABELS.map((o, idx) => (
                <span key={o}>
                  {o}:{" "}
                  <span className="text-chalk">
                    {answers.split("").filter((c) => c === o).length}
                  </span>{" "}
                  · key{" "}
                  <span className="text-chalk">
                    {keyAnswers ? keyAnswers.split("").filter((c) => c === o).length : "—"}
                  </span>
                  {idx === 1 ? "" : ""}
                </span>
              ))}
            </div>
          </div>

          {message && (
            <div
              className={`mt-3 rounded-lg border px-3 py-2 text-[12px] ${
                message.kind === "warn"
                  ? "border-warn/40 bg-warn/10 text-warn"
                  : message.kind === "bad"
                    ? "border-bad/40 bg-bad/10 text-bad"
                    : "border-good/40 bg-good/10 text-good"
              }`}
            >
              {message.text}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "good" | "bad" | "warn" | "mist" | "accent";
}) {
  const tones: Record<string, string> = {
    good: "text-good border-good/25 bg-good/8",
    bad: "text-bad border-bad/25 bg-bad/8",
    warn: "text-warn border-warn/25 bg-warn/8",
    accent: "text-accent border-accent/25 bg-accent/8",
    mist: "text-mist border-line bg-panel",
  };
  return (
    <div className={`rounded-xl border px-3 py-2 ${tones[tone]}`}>
      <div className="hud text-[9.5px] uppercase tracking-wider opacity-75">{label}</div>
      <div className="mt-0.5 text-lg font-semibold leading-none">{value}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="hud mb-1 block text-[9.5px] uppercase tracking-wider text-mist">
        {label}
      </span>
      {children}
    </label>
  );
}
