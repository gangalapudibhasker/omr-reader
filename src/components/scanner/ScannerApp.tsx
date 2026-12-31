"use client";

import { useCallback, useRef, useState } from "react";
import { CameraStage, type CapturePayload } from "@/components/scanner/CameraStage";
import { ResultPanel } from "@/components/scanner/ResultPanel";
import { runPipeline, type PipelineResult } from "@/lib/omr/pipeline";
import { makeDemoCapture } from "@/lib/omr/demoCapture";
import { renderSheetToImageData } from "@/lib/omr/renderSheet";
import { cornerMarksPxL, getLayout } from "@/lib/omr/layouts";
import type { Quad } from "@/lib/omr/types";

type LogLine = { t: string; text: string; tone?: "ok" | "warn" | "bad" | "dim" };

type Props = {
  keyAnswers: string | null;
  sheetCode: string;
  examTitle: string;
  layoutId?: string;
};

export function ScannerApp({ keyAnswers, sheetCode, examTitle, layoutId }: Props) {
  const layout = getLayout(layoutId);
  const [log, setLog] = useState<LogLine[]>([
    { t: stamp(), text: `ENGINE READY · sheet ${sheetCode} [${layout.id}: ${layout.columns}x${layout.rowsPerColumn}${layout.roll ? " + roll" : ""}] · key ${keyAnswers ? "loaded" : "MISSING"}`, tone: "ok" },
    { t: stamp(), text: `exam · ${examTitle}`, tone: "dim" },
    { t: stamp(), text: "pipeline: grayscale → otsu → CCL mark search → homography warp → 400 ROI fill ratio → classify", tone: "dim" },
  ]);
  const [result, setResult] = useState<(PipelineResult & { source: "camera" | "demo" | "upload" }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [autoCapture, setAutoCapture] = useState(true);
  const [debugOverlay, setDebugOverlay] = useState(false);
  const [holdMs, setHoldMs] = useState(850);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const logBoxRef = useRef<HTMLDivElement | null>(null);

  const push = useCallback((text: string, tone?: LogLine["tone"]) => {
    setLog((prev) => {
      const next = [...prev, { t: stamp(), text, tone }];
      return next.slice(-160);
    });
    window.setTimeout(() => {
      logBoxRef.current?.scrollTo({ top: logBoxRef.current.scrollHeight, behavior: "smooth" });
    }, 20);
  }, []);

  const process = useCallback(
    (image: ImageData, quad: Quad | null, source: "camera" | "demo" | "upload") => {
      setBusy(true);
      setFailed(null);
      push(`FRAME ${image.width}×${image.height} received from ${source.toUpperCase()} · running on-device pipeline…`);
      window.setTimeout(() => {
        try {
          const res = runPipeline(image, { knownQuad: quad, layout });
          if (!res) {
            setFailed("Corner detection failed on this frame — the four registration marks were not found.");
            push("PIPELINE ABORT · registration marks not resolved", "bad");
            setBusy(false);
            return;
          }
          setResult({ ...res, source });
          res.timings.forEach((t) => push(`${t.label} · ${t.detail}`, t.detail.startsWith("FAILED") ? "warn" : "ok"));
          push(
            `READ OK · ${res.read.stats.filled} filled / ${res.read.stats.blank} blank / ${res.read.stats.multiple} double · ${res.totalMs.toFixed(0)} ms`,
            "ok",
          );
        } catch (err) {
          setFailed(err instanceof Error ? err.message : "pipeline error");
          push(`PIPELINE ERROR · ${err instanceof Error ? err.message : err}`, "bad");
        }
        setBusy(false);
      }, 40);
    },
    [push],
  );

  const onCapture = useCallback(
    (payload: CapturePayload) => process(payload.image, payload.quad, payload.source),
    [process],
  );

  const runDemo = useCallback(
    (withNoise = true) => {
      setBusy(true);
      push("SYNTHETIC CAPTURE · rendering sheet template + desk background + perspective jitter…");
      window.setTimeout(() => {
        const demo = makeDemoCapture({ jitter: withNoise ? 0.045 : 0.005, layout });
        setBusy(false);
        if (!demo) {
          push("SYNTHETIC CAPTURE FAILED · canvas unavailable", "bad");
          return;
        }
        push(`sheet placed at ${demo.width}×${demo.height} frame · layout ${demo.layoutId} · true answers known (ground truth)${demo.roll ? ` · true roll ${demo.roll}` : ""}`, "dim");
        process(demo.frame, null, "demo");
      }, 30);
    },
    [process, push],
  );

  const runCleanSheet = useCallback(() => {
    // perfect fronto-parallel sheet: isolates the bubble reader from detection
    setBusy(true);
    window.setTimeout(() => {
      const sheet = renderSheetToImageData(620, { fills: null, layout });
      if (!sheet) {
        setBusy(false);
        push("RENDER FAILED", "bad");
        return;
      }
      setBusy(false);
      push("FLAT TEMPLATE · feeding an already-rectified sheet into the bubble reader", "dim");
      // the quad the detector would have produced = the mark centres in the sheet
      const marks = cornerMarksPxL(sheet.imageData.width, layout).map((m) => ({
        x: m.x,
        y: m.y,
      })) as Quad;
      const res = runPipeline(sheet.imageData, { knownQuad: marks, outWidth: 900, layout });
      if (res) {
        setResult({ ...res, source: "demo" });
        push(`READ OK · all bubbles empty as expected (${res.read.stats.blank} blank)`, "ok");
      } else {
        push("FLAT TEMPLATE READ FAILED", "bad");
      }
    }, 30);
  }, [push]);

  const onFile = useCallback(
    async (file: File) => {
      push(`UPLOAD · ${file.name} (${Math.round(file.size / 1024)} KB)`);
      try {
        const url = URL.createObjectURL(file);
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error("decode failed"));
          img.src = url;
        });
        const maxW = 1600;
        const scale = Math.min(1, maxW / img.naturalWidth);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.naturalWidth * scale);
        canvas.height = Math.round(img.naturalHeight * scale);
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new Error("canvas unavailable");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        process(ctx.getImageData(0, 0, canvas.width, canvas.height), null, "upload");
      } catch (err) {
        push(`UPLOAD ERROR · ${err instanceof Error ? err.message : err}`, "bad");
      }
    },
    [process, push],
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          <CameraStage
            onCapture={onCapture}
            onLog={(l) => push(l, "ok")}
            autoCapture={autoCapture}
            debugOverlay={debugOverlay}
            holdMs={holdMs}
          />

          <div className="card p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Toggle
                label="Auto-capture on lock"
                checked={autoCapture}
                onChange={setAutoCapture}
              />
              <Toggle
                label="Debug blobs"
                checked={debugOverlay}
                onChange={setDebugOverlay}
              />
              <label className="hud ml-auto flex items-center gap-2 text-[10.5px] text-mist">
                hold
                <input
                  type="range"
                  min={250}
                  max={2000}
                  step={50}
                  value={holdMs}
                  onChange={(e) => setHoldMs(Number(e.target.value))}
                  className="h-1 w-28 accent-cyan-400"
                />
                <span className="w-14 text-right text-chalk">{holdMs} ms</span>
              </label>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
              <span className="hud mr-1 text-[10px] uppercase tracking-wider text-mist">
                no printed sheet?
              </span>
              <button
                onClick={() => runDemo(true)}
                className="rounded-lg border border-accent/35 bg-accent/10 px-3 py-1.5 text-[12px] font-medium text-accent transition hover:bg-accent/20"
              >
                Generate synthetic capture
              </button>
              <button
                onClick={runCleanSheet}
                className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-mist transition hover:text-chalk"
              >
                Feed flat template
              </button>
              <button
                onClick={() => fileRef.current?.click()}
                className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-mist transition hover:text-chalk"
              >
                Upload a photo
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onFile(f);
                  e.target.value = "";
                }}
              />
            </div>
          </div>
        </div>

        <div className="card flex min-h-[420px] flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-3.5 py-2.5">
            <div className="hud flex items-center gap-2 text-[10.5px] text-mist">
              <span className="h-1.5 w-1.5 rounded-full bg-good" />
              device pipeline console
            </div>
            <button
              onClick={() => setLog([])}
              className="hud text-[10px] text-mist/70 transition hover:text-chalk"
            >
              clear
            </button>
          </div>
          <div
            ref={logBoxRef}
            className="hud max-h-[520px] min-h-[300px] flex-1 space-y-1 overflow-y-auto px-3.5 py-3 text-[11px] leading-relaxed"
          >
            {log.map((l, i) => (
              <div key={i} className="flex gap-2">
                <span className="shrink-0 text-mist/40">{l.t}</span>
                <span
                  className={
                    l.tone === "ok"
                      ? "text-good/90"
                      : l.tone === "warn"
                        ? "text-warn"
                        : l.tone === "bad"
                          ? "text-bad"
                          : l.tone === "dim"
                            ? "text-mist/60"
                            : "text-chalk/85"
                  }
                >
                  {l.text}
                </span>
              </div>
            ))}
            {busy && (
              <div className="flex gap-2 text-accent">
                <span className="shrink-0 text-mist/40">{stamp()}</span>
                <span className="animate-pulse">processing…</span>
              </div>
            )}
          </div>
          <div className="border-t border-line px-3.5 py-2.5 text-[11px] text-mist">
            <span className="hud text-[10px] uppercase tracking-wider text-mist/70">
              capture checklist
            </span>
            <ul className="mt-1.5 grid gap-1 sm:grid-cols-2">
              {[
                "All 4 black corner squares visible",
                "Sheet inside the cyan guide",
                "Camera parallel to the desk",
                "No shadow across the grid",
              ].map((c) => (
                <li key={c} className="flex items-start gap-1.5">
                  <span className="mt-[5px] h-1 w-1 shrink-0 rounded-full bg-accent/70" />
                  <span className="text-mist/85">{c}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {failed && !result && (
        <div className="card border-bad/35 bg-bad/8 p-4 text-[12.5px] text-bad">
          {failed}
        </div>
      )}

      {result && (
        <ResultPanel
          result={result}
          keyAnswers={keyAnswers}
          source={result.source}
          onRetake={() => {
            setResult(null);
            setFailed(null);
            push("RESULT DISCARDED · ready for next sheet", "dim");
          }}
          onLog={(l) => push(l, "ok")}
        />
      )}
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      onClick={() => onChange(!checked)}
      className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11.5px] transition ${
        checked
          ? "border-accent/40 bg-accent/12 text-accent"
          : "border-line bg-panel text-mist hover:text-chalk"
      }`}
    >
      <span
        className={`relative h-3.5 w-6 rounded-full transition ${checked ? "bg-accent/70" : "bg-line-2"}`}
      >
        <span
          className={`absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white transition-all ${checked ? "left-3" : "left-0.5"}`}
        />
      </span>
      {label}
    </button>
  );
}

function stamp() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}.${String(d.getMilliseconds()).padStart(3, "0")}`;
}
