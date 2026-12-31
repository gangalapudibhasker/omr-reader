import { detectSheetCorners, scaleQuad } from "./detect";
import { grayFrom, otsuThreshold, warpRegion } from "./imaging";
import { CLASSIC, cornerMarksPxL, type SheetLayoutDef } from "./layouts";
import { readSheet } from "./readSheet";
import type { Quad, SheetRead } from "./types";

export type PipelineStep = {
  label: string;
  ms: number;
  detail: string;
};

export type PipelineResult = {
  warped: ImageData;
  read: SheetRead;
  quad: Quad;
  capture: { width: number; height: number };
  timings: PipelineStep[];
  totalMs: number;
  detectionQuality: number;
  otsu: number;
  outWidth: number;
  outHeight: number;
  layoutId: string;
};

export function imageDataToCanvas(img: ImageData) {
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (ctx) ctx.putImageData(img, 0, 0);
  return { canvas, ctx };
}

export function downscale(img: ImageData, targetW: number): ImageData {
  if (img.width <= targetW) return img;
  const { canvas } = imageDataToCanvas(img);
  const scale = targetW / img.width;
  const w = targetW;
  const h = Math.max(1, Math.round(img.height * scale));
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d", { willReadFrequently: true });
  if (!ctx) return img;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(canvas, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/**
 * The complete on-device OMR pipeline.
 *
 * Flutter: this is `OmrEngine.processCapture()` in `lib/engine/omr_engine.dart`
 * — the Dart code calls the identical steps through `opencv_dart` FFI
 * (cvtColor → threshold → findContours → getPerspectiveTransform →
 * warpPerspective → ROI mean/countNonZero).
 */
export function runPipeline(
  source: ImageData,
  opts: {
    knownQuad?: Quad | null;
    analysisWidth?: number;
    outWidth?: number;
    layout?: SheetLayoutDef;
  } = {},
): PipelineResult | null {
  const layout = opts.layout ?? CLASSIC;
  const timings: PipelineStep[] = [];
  const t0 = performance.now();
  const analysisWidth = opts.analysisWidth ?? 300;
  const outWidth = opts.outWidth ?? 900;
  const outHeight = Math.round(outWidth / layout.aspect);

  const small = downscale(source, analysisWidth);
  timings.push({
    label: "Downscale + cvtColor(RGB2GRAY)",
    ms: 0,
    detail: `${source.width}×${source.height} → ${small.width}×${small.height}`,
  });

  let quad: Quad | null = opts.knownQuad ?? null;
  let quality = 1;
  let detectionMs = 0;

  if (!quad) {
    const t = performance.now();
    const det = detectSheetCorners(small);
    detectionMs = performance.now() - t;
    if (!det.ok || !det.points) {
      timings.push({
        label: "Registration mark search",
        ms: detectionMs,
        detail: `FAILED (${det.reason}) · marks=${det.marksFound}/4 · candidates=${det.candidates.length}`,
      });
      return null;
    }
    quad = scaleQuad(det.points, source.width / small.width, source.height / small.height);
    quality = det.quality;
    timings.push({
      label: "Registration mark search (4 corners)",
      ms: detectionMs,
      detail: `locked · quality ${(quality * 100).toFixed(0)}% · area ${(det.areaRatio * 100).toFixed(1)}% of frame`,
    });
  } else {
    timings.push({
      label: "Corner quad supplied by caller",
      ms: 0,
      detail: "skipped live detection",
    });
  }

  const t1 = performance.now();
  const gray = grayFrom(source.data, source.width * source.height);
  const otsu = otsuThreshold(gray);
  timings.push({
    label: "Otsu threshold (full resolution)",
    ms: performance.now() - t1,
    detail: `T=${otsu} · ink level used for fill ratio`,
  });

  const t2 = performance.now();
  // IMPORTANT: the detected quad is formed by the four REGISTRATION MARKS, so
  // the destination quad must be the marks' own positions in the output grid —
  // not the output rectangle corners. Otherwise every ROI lands ~12% off.
  const dst = cornerMarksPxL(outWidth, layout).map((m) => ({ x: m.x, y: m.y })) as Quad;
  const paper = new ImageData(
    new Uint8ClampedArray(outWidth * outHeight * 4).fill(255),
    outWidth,
    outHeight,
  );
  const warped = warpRegion(source, quad, dst, outWidth, outHeight, paper);
  timings.push({
    label: "Crop + perspective transform (deskew)",
    ms: performance.now() - t2,
    detail: `homography (marks → mark grid) → ${outWidth}×${outHeight} (A4 @ ${Math.round((outWidth / layout.sheetW) * 150)} dpi)`,
  });
  if (!warped) return null;

  const t3 = performance.now();
  const read = readSheet(warped, {}, layout);
  timings.push({
    label: `Bubble extraction · ${layout.totalQuestions} Q × ${layout.options} options${layout.roll ? " + roll grid" : ""}`,
    ms: performance.now() - t3,
    detail: `${layout.totalQuestions * layout.options} ROIs · adaptive fill threshold ${read.threshold.toFixed(3)} · otsu ${read.otsu}${read.roll ? ` · roll ${read.roll}` : ""}`,
  });

  const totalMs = performance.now() - t0;
  timings.push({
    label: "Classification (A/B/C/D, blank, double-mark)",
    ms: 0,
    detail: `${read.stats.filled} filled · ${read.stats.blank} blank · ${read.stats.multiple} double · avg confidence ${(read.stats.avgConfidence * 100).toFixed(0)}%`,
  });

  return {
    warped,
    read,
    quad,
    capture: { width: source.width, height: source.height },
    timings: timings.map((s, i) => ({
      ...s,
      ms: i === 0 ? timings[0].ms : Math.round(s.ms * 10) / 10,
    })),
    totalMs: Math.round(totalMs * 10) / 10,
    detectionQuality: Math.round(quality * 100) / 100,
    otsu,
    outWidth,
    outHeight,
    layoutId: layout.id,
  };
}

export const REFERENCE_RESOLUTION = { w: CLASSIC.sheetW, h: CLASSIC.sheetH };
