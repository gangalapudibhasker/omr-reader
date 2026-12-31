"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SHEET_ASPECT } from "@/lib/omr/layout";
import { detectSheetCorners } from "@/lib/omr/detect";
import type { Detection, GuideRect, Quad } from "@/lib/omr/types";

export type CapturePayload = {
  image: ImageData;
  quad: Quad | null;
  detection: Detection;
  source: "camera" | "upload";
  torch: boolean;
};

type Props = {
  onCapture: (payload: CapturePayload) => void;
  onLog?: (line: string) => void;
  autoCapture: boolean;
  debugOverlay: boolean;
  holdMs?: number;
};

type CamState = "idle" | "starting" | "live" | "error";

export function CameraStage({
  onCapture,
  onLog,
  autoCapture,
  debugOverlay,
  holdMs = 850,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const analysisRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastRunRef = useRef(0);
  const stableSinceRef = useRef<number | null>(null);
  const lastPointsRef = useRef<Quad | null>(null);
  const capturedRef = useRef(false);
  const detRef = useRef<Detection | null>(null);

  const [state, setState] = useState<CamState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [fps, setFps] = useState(0);
  const [hud, setHud] = useState({
    ok: false,
    marks: 0,
    quality: 0,
    alignment: 0,
    area: 0,
    reason: "searching" as Detection["reason"],
    hold: 0,
  });
  const [flash, setFlash] = useState(false);

  const log = useCallback(
    (line: string) => onLog?.(line),
    [onLog],
  );

  /* ------------------------------ guide rect ----------------------------- */
  const guideFor = (aw: number, ah: number): GuideRect => {
    let gh = ah * 0.9;
    let gw = gh * SHEET_ASPECT;
    if (gw > aw * 0.92) {
      gw = aw * 0.92;
      gh = gw / SHEET_ASPECT;
    }
    return { x: (aw - gw) / 2, y: (ah - gh) / 2, w: gw, h: gh };
  };

  /* ------------------------------ overlay -------------------------------- */
  const drawOverlay = useCallback(
    (det: Detection | null, guide: GuideRect, aw: number, ah: number) => {
      const canvas = overlayRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const cw = canvas.width;
      const ch = canvas.height;
      const sx = cw / aw;
      const sy = ch / ah;
      ctx.clearRect(0, 0, cw, ch);

      const g = {
        x: guide.x * sx,
        y: guide.y * sy,
        w: guide.w * sx,
        h: guide.h * sy,
      };

      // dim everything outside the guide
      ctx.fillStyle = "rgba(4,7,12,0.55)";
      ctx.beginPath();
      ctx.rect(0, 0, cw, ch);
      ctx.rect(g.x, g.y, g.w, g.h);
      ctx.fill("evenodd");

      const ok = !!det?.ok;
      const color = ok ? "#34d399" : det && det.marksFound > 0 ? "#fbbf24" : "#22d3ee";

      // guide frame + corner brackets
      ctx.strokeStyle = "rgba(148,163,184,0.35)";
      ctx.lineWidth = 1;
      ctx.strokeRect(g.x, g.y, g.w, g.h);
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      const bl = Math.min(g.w, g.h) * 0.11;
      const corners: [number, number, number, number][] = [
        [g.x, g.y, 1, 1],
        [g.x + g.w, g.y, -1, 1],
        [g.x + g.w, g.y + g.h, -1, -1],
        [g.x, g.y + g.h, 1, -1],
      ];
      for (const [x, y, dx, dy] of corners) {
        ctx.beginPath();
        ctx.moveTo(x + dx * bl, y);
        ctx.lineTo(x, y);
        ctx.lineTo(x, y + dy * bl);
        ctx.stroke();
      }

      if (debugOverlay && det) {
        ctx.strokeStyle = "rgba(56,189,248,0.45)";
        ctx.lineWidth = 1;
        for (const c of det.candidates) {
          ctx.strokeRect(c.x * sx, c.y * sy, c.w * sx, c.h * sy);
        }
      }

      if (det?.points) {
        const p = det.points;
        ctx.beginPath();
        ctx.moveTo(p[0].x * sx, p[0].y * sy);
        for (let i = 1; i < 4; i++) ctx.lineTo(p[i].x * sx, p[i].y * sy);
        ctx.closePath();
        ctx.strokeStyle = ok ? "#34d399" : "#fbbf24";
        ctx.lineWidth = 2.5;
        ctx.setLineDash(ok ? [] : [7, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = ok ? "rgba(52,211,153,0.12)" : "rgba(251,191,36,0.10)";
        ctx.fill();

        for (let i = 0; i < 4; i++) {
          const x = p[i].x * sx;
          const y = p[i].y * sy;
          ctx.beginPath();
          ctx.arc(x, y, 6, 0, Math.PI * 2);
          ctx.fillStyle = ok ? "#34d399" : "#fbbf24";
          ctx.fill();
          ctx.beginPath();
          ctx.arc(x, y, 11, 0, Math.PI * 2);
          ctx.strokeStyle = ok ? "rgba(52,211,153,0.55)" : "rgba(251,191,36,0.5)";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      // hold-progress ring while auto-capture is arming
      if (ok && autoCapture && stableSinceRef.current) {
        const progress = Math.min(
          1,
          (performance.now() - stableSinceRef.current) / holdMs,
        );
        const cxp = cw / 2;
        const cyp = g.y + g.h + 22 > ch - 10 ? ch - 26 : g.y + g.h + 22;
        ctx.beginPath();
        ctx.arc(cxp, cyp, 13, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
        ctx.strokeStyle = "#22d3ee";
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    },
    [autoCapture, debugOverlay, holdMs],
  );

  /* ------------------------------ detection loop ------------------------- */
  const tick = useCallback(
    (now: number) => {
      rafRef.current = requestAnimationFrame(tick);
      const video = videoRef.current;
      if (!video || video.readyState < 2) return;
      if (now - lastRunRef.current < 95) return;
      const dt = now - lastRunRef.current;
      lastRunRef.current = now;
      setFps(Math.round(1000 / Math.max(1, dt)));

      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) return;

      const analysis = analysisRef.current;
      if (!analysis) return;
      const aw = 300;
      const ah = Math.max(1, Math.round((aw * vh) / vw));
      if (analysis.width !== aw || analysis.height !== ah) {
        analysis.width = aw;
        analysis.height = ah;
      }
      const actx = analysis.getContext("2d", { willReadFrequently: true });
      if (!actx) return;
      actx.drawImage(video, 0, 0, aw, ah);
      let frame: ImageData;
      try {
        frame = actx.getImageData(0, 0, aw, ah);
      } catch {
        return;
      }

      const guide = guideFor(aw, ah);
      const det = detectSheetCorners(frame, guide);
      detRef.current = det;

      // stability: all four corners must barely move between frames
      const prev = lastPointsRef.current;
      let stable = false;
      if (det.ok && det.points) {
        if (prev) {
          let maxDelta = 0;
          for (let i = 0; i < 4; i++) {
            maxDelta = Math.max(
              maxDelta,
              Math.hypot(det.points[i].x - prev[i].x, det.points[i].y - prev[i].y),
            );
          }
          stable = maxDelta < Math.hypot(aw, ah) * 0.02;
        }
        lastPointsRef.current = det.points;
      } else {
        lastPointsRef.current = null;
        stableSinceRef.current = null;
      }

      if (stable && det.ok) {
        if (stableSinceRef.current === null) stableSinceRef.current = now;
      } else if (!stable) {
        stableSinceRef.current = null;
      }

      const hold =
        stableSinceRef.current !== null
          ? Math.min(1, (now - stableSinceRef.current) / holdMs)
          : 0;

      setHud({
        ok: det.ok,
        marks: det.marksFound,
        quality: det.quality,
        alignment: det.alignment,
        area: det.areaRatio,
        reason: det.reason,
        hold,
      });
      drawOverlay(det, guide, aw, ah);

      if (autoCapture && hold >= 1 && !capturedRef.current) {
        capturedRef.current = true;
        captureNow("auto");
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [autoCapture, drawOverlay, holdMs],
  );

  /* ------------------------------ capture -------------------------------- */
  const captureNow = useCallback(
    (mode: "auto" | "manual") => {
      const video = videoRef.current;
      const det = detRef.current;
      if (!video || !video.videoWidth) return;
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(video, 0, 0);
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);

      const aw = 300;
      const ah = Math.max(1, Math.round((aw * video.videoHeight) / video.videoWidth));
      const quad = det?.points
        ? (det.points.map((p) => ({
            x: (p.x / aw) * canvas.width,
            y: (p.y / ah) * canvas.height,
          })) as Quad)
        : null;

      setFlash(true);
      window.setTimeout(() => setFlash(false), 260);
      if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(28);
      log(
        `${mode.toUpperCase()} CAPTURE · ${canvas.width}×${canvas.height} · marks ${det?.marksFound ?? 0}/4 · quality ${Math.round((det?.quality ?? 0) * 100)}%`,
      );
      onCapture({ image, quad, detection: det ?? ({} as Detection), source: "camera", torch: torchOn });
      capturedRef.current = true;
      window.setTimeout(() => {
        capturedRef.current = false;
        stableSinceRef.current = null;
      }, 1400);
    },
    [log, onCapture, torchOn],
  );

  /* ------------------------------ lifecycle ------------------------------ */
  const start = useCallback(async () => {
    setState("starting");
    setError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera API not available in this browser context");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      const track = stream.getVideoTracks()[0];
      const caps = (track.getCapabilities?.() ?? {}) as MediaTrackCapabilities & {
        torch?: boolean;
      };
      setTorchSupported(!!caps.torch);
      setState("live");
      capturedRef.current = false;
      log(
        `CAMERA READY · ${track.getSettings().width ?? "?"}×${track.getSettings().height ?? "?"} · ${track.label || "rear camera"} · torch ${caps.torch ? "supported" : "unsupported"}`,
      );
      lastRunRef.current = performance.now();
      if (rafRef.current === null) rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "unknown camera error";
      setError(msg);
      setState("error");
      log(`CAMERA ERROR · ${msg}`);
    }
  }, [log, tick]);

  const stop = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setState("idle");
    setTorchOn(false);
    log("CAMERA STOPPED");
  }, [log]);

  useEffect(() => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(rect.width));
      canvas.height = Math.max(1, Math.round(rect.height));
      const det = detRef.current;
      if (det) {
        const aw = 300;
        const ah = Math.round((aw * canvas.height) / Math.max(1, canvas.width));
        drawOverlay(det, guideFor(aw, ah), aw, ah);
      }
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawOverlay]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({
        advanced: [{ torch: !torchOn } as unknown as MediaTrackConstraintSet],
      } as MediaTrackConstraints);
      setTorchOn(!torchOn);
      log(`FLASH ${!torchOn ? "ON" : "OFF"}`);
    } catch {
      log("FLASH unavailable on this device — using screen fill-light instead");
    }
  };

  const reasonText: Record<Detection["reason"], string> = {
    ready: "SHEET LOCKED",
    searching: "SEARCHING FOR REGISTRATION MARKS",
    "few-marks": `MARKS ${hud.marks}/4 — SHOW ALL FOUR CORNERS`,
    "too-small": "MOVE CLOSER — SHEET TOO SMALL IN FRAME",
    "off-guide": "ALIGN SHEET INSIDE THE GUIDE",
    "bad-angle": "REDUCE TILT — HOLD CAMERA PARALLEL",
    unstable: "HOLD STEADY",
  };

  return (
    <div className="relative overflow-hidden rounded-2xl border border-line bg-black">
      <div className="relative aspect-[4/3] w-full sm:aspect-video">
        <video
          ref={videoRef}
          playsInline
          muted
          className="absolute inset-0 h-full w-full bg-black object-cover"
        />
        <canvas ref={overlayRef} className="absolute inset-0 h-full w-full" />
        <canvas ref={analysisRef} className="hidden" />

        {flash && <div className="absolute inset-0 bg-white/80" />}

        {state !== "live" && (
          <div className="absolute inset-0 grid place-items-center bg-ink-2/92 px-6 text-center">
            <div className="max-w-sm">
              <div className="hud mb-2 text-[11px] text-accent">
                {state === "starting" ? "INITIALISING SENSOR…" : "CAMERA OFFLINE"}
              </div>
              <p className="text-sm text-mist">
                {state === "error"
                  ? error
                  : "Start the rear camera to run live registration-mark detection. Nothing leaves the device — the whole CV pipeline runs in-page (Flutter: OpenCV via FFI)."}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  onClick={start}
                  className="rounded-lg bg-accent px-4 py-2 text-[13px] font-semibold text-ink transition hover:bg-accent-2"
                >
                  {state === "error" ? "Retry camera" : "Start camera"}
                </button>
                <span className="hud text-[10.5px] text-mist/70">
                  or use the synthetic sheet below
                </span>
              </div>
            </div>
          </div>
        )}

        {state === "live" && (
          <>
            <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
              <div className="hud rounded-lg border border-white/10 bg-black/65 px-2.5 py-1.5 text-[10.5px] backdrop-blur">
                <div className={hud.ok ? "text-good" : "text-warn"}>
                  {reasonText[hud.reason]}
                </div>
                <div className="mt-1 flex items-center gap-2 text-mist">
                  <span>marks {hud.marks}/4</span>
                  <span>·</span>
                  <span>q {(hud.quality * 100).toFixed(0)}%</span>
                  <span>·</span>
                  <span>align {(hud.alignment * 100).toFixed(0)}%</span>
                  <span>·</span>
                  <span>{fps} fps</span>
                </div>
                <div className="mt-1.5 h-1 w-40 overflow-hidden rounded-full bg-white/10">
                  <div
                    className={`h-full rounded-full transition-all duration-150 ${hud.ok ? "bg-good" : "bg-warn"}`}
                    style={{ width: `${Math.max(4, hud.hold * 100)}%` }}
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={toggleTorch}
                  title={torchSupported ? "Toggle torch" : "Torch not supported here"}
                  className={`grid h-9 w-9 place-items-center rounded-lg border backdrop-blur transition ${
                    torchOn
                      ? "border-warn/60 bg-warn/25 text-warn"
                      : "border-white/15 bg-black/60 text-mist hover:text-chalk"
                  }`}
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7">
                    <path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2Z" strokeLinejoin="round" />
                  </svg>
                </button>
                <button
                  onClick={stop}
                  className="grid h-9 w-9 place-items-center rounded-lg border border-white/15 bg-black/60 text-mist backdrop-blur transition hover:text-bad"
                  title="Stop camera"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <rect x="6" y="6" width="12" height="12" rx="2" />
                  </svg>
                </button>
              </div>
            </div>

            <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="hud text-[10px] text-mist/80">
                auto-capture {autoCapture ? "ARMED" : "OFF"} · hold {holdMs} ms
              </div>
              <button
                onClick={() => captureNow("manual")}
                className="group flex items-center gap-2 rounded-full border-2 border-white/70 bg-white/10 px-4 py-2 text-[12.5px] font-semibold text-white backdrop-blur transition hover:bg-white/20"
              >
                <span className="h-3 w-3 rounded-full bg-white transition group-active:scale-90" />
                Capture now
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
