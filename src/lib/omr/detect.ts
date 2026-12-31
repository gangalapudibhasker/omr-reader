import {
  binarize,
  cornerAngleError,
  grayFrom,
  orderQuad,
  otsuThreshold,
  quadArea,
} from "./imaging";
import type { Detection, GuideRect, Pt, Quad } from "./types";

/**
 * Real time OMR sheet corner detection.
 *
 * Flutter equivalent: `OmrEngine.detectMarks()` (lib/engine/omr_engine.dart) —
 * cv::adaptiveThreshold + cv::connectedComponentsWithStats + geometry filters.
 * Google ML Kit's DocumentScanner can supply a fallback quad, but the four
 * printed registration marks are far more reliable under exam-hall lighting.
 *
 * Why not a plain Otsu split? On a real desk the histogram has THREE modes
 * (ink ~20, desk ~110, paper ~255). Otsu splits desk|paper, so every desk
 * pixel becomes "dark" and swallows the marks. Instead we:
 *
 *   1. RGB -> grayscale                              (cv::cvtColor)
 *   2. Otsu -> estimate the paper class + its mean    (cv::threshold OTSU)
 *   3. build a dilated PAPER mask (the only place a mark can legally be)
 *   4. local adaptive threshold: a pixel is ink only if it is much darker than
 *      the mean of its neighbourhood  -> uniform desk/shadow is never ink
 *   5. connected components, then geometry filters: square-ish, solid,
 *      correctly sized, not touching the frame border
 *   6. keep the 4 best mutually distant blobs -> order TL, TR, BR, BL
 *   7. sanity check the quad (area, 90 deg corners, alignment with UI guide)
 */

type Blob = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  area: number;
  sum: number;
  cx: number;
  cy: number;
};

const EMPTY: Detection = {
  ok: false,
  points: null,
  marksFound: 0,
  areaRatio: 0,
  quality: 0,
  alignment: 0,
  reason: "searching",
  candidates: [],
};

/* ---------------------------- helpers ---------------------------------- */

function labelBlobs(dark: Uint8Array, w: number, h: number, gray: Uint8Array) {
  const n = w * h;
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  const blobs: Blob[] = [];

  for (let start = 0; start < n; start++) {
    if (seen[start] || !dark[start]) continue;
    seen[start] = 1;
    let sp = 0;
    stack[sp++] = start;
    let area = 0;
    let sum = 0;
    let x0 = w;
    let y0 = h;
    let x1 = 0;
    let y1 = 0;
    let sumX = 0;
    let sumY = 0;

    while (sp > 0) {
      const idx = stack[--sp];
      const px = idx % w;
      const py = (idx - px) / w;
      area++;
      sum += gray[idx];
      sumX += px;
      sumY += py;
      if (px < x0) x0 = px;
      if (px > x1) x1 = px;
      if (py < y0) y0 = py;
      if (py > y1) y1 = py;

      if (px > 0) {
        const j = idx - 1;
        if (!seen[j] && dark[j]) {
          seen[j] = 1;
          stack[sp++] = j;
        }
      }
      if (px < w - 1) {
        const j = idx + 1;
        if (!seen[j] && dark[j]) {
          seen[j] = 1;
          stack[sp++] = j;
        }
      }
      if (py > 0) {
        const j = idx - w;
        if (!seen[j] && dark[j]) {
          seen[j] = 1;
          stack[sp++] = j;
        }
      }
      if (py < h - 1) {
        const j = idx + w;
        if (!seen[j] && dark[j]) {
          seen[j] = 1;
          stack[sp++] = j;
        }
      }
    }

    blobs.push({ x0, y0, x1, y1, area, sum, cx: sumX / area, cy: sumY / area });
  }
  return blobs;
}

/** integral image for O(1) box means */
function integral(gray: Uint8Array, w: number, h: number) {
  const ii = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const src = y * w;
    const dst = (y + 1) * (w + 1);
    const prev = dst - (w + 1);
    for (let x = 0; x < w; x++) {
      rowSum += gray[src + x];
      ii[dst + x + 1] = ii[prev + x + 1] + rowSum;
    }
  }
  return ii;
}

function boxMean(
  ii: Float64Array,
  w: number,
  h: number,
  x: number,
  y: number,
  r: number,
): number {
  const x0 = Math.max(0, x - r);
  const y0 = Math.max(0, y - r);
  const x1 = Math.min(w, x + r + 1);
  const y1 = Math.min(h, y + r + 1);
  const stride = w + 1;
  const sum =
    ii[y1 * stride + x1] - ii[y0 * stride + x1] - ii[y1 * stride + x0] + ii[y0 * stride + x0];
  const count = (x1 - x0) * (y1 - y0);
  return count ? sum / count : 255;
}

/** separable binary dilation */
function dilate(mask: Uint8Array, w: number, h: number, r: number) {
  if (r <= 0) return mask;
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let v = 0;
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w - 1, x + r);
      for (let i = x0; i <= x1; i++) {
        if (mask[row + i]) {
          v = 1;
          break;
        }
      }
      tmp[row + x] = v;
    }
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      let v = 0;
      const y0 = Math.max(0, y - r);
      const y1 = Math.min(h - 1, y + r);
      for (let i = y0; i <= y1; i++) {
        if (tmp[i * w + x]) {
          v = 1;
          break;
        }
      }
      out[y * w + x] = v;
    }
  }
  return out;
}

/* --------------------------- main detector ------------------------------ */

export function detectSheetCorners(frame: ImageData, guide?: GuideRect): Detection {
  const w = frame.width;
  const h = frame.height;
  const n = w * h;
  if (n === 0) return EMPTY;

  const gray = grayFrom(frame.data, n);
  const otsu = otsuThreshold(gray);

  let paperSum = 0;
  let paperN = 0;
  for (let i = 0; i < n; i++) {
    if (gray[i] >= otsu) {
      paperSum += gray[i];
      paperN++;
    }
  }
  const paperMean = paperN > n * 0.03 ? paperSum / paperN : Math.max(otsu + 20, 200);

  // paper mask, dilated so marks sitting just inside the sheet edge survive
  const paper = new Uint8Array(n);
  for (let i = 0; i < n; i++) paper[i] = gray[i] >= otsu ? 1 : 0;
  const radius = Math.max(2, Math.min(16, Math.round(Math.hypot(w, h) * 0.022)));
  const paperRegion = dilate(paper, w, h, radius);

  // local adaptive ink mask
  const ii = integral(gray, w, h);
  const win = Math.max(6, Math.round(w * 0.09));
  const localFactor = 0.68;
  const absoluteInk = Math.max(40, paperMean * 0.62);
  const adaptive = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const g = gray[i];
      if (g >= absoluteInk) continue;
      if (!paperRegion[i]) continue;
      if (g < boxMean(ii, w, h, x, y, win) * localFactor) adaptive[i] = 1;
    }
  }

  const primary = evaluate(gray, adaptive, w, h, n, guide);
  if (primary.ok) return primary;

  // fallback: plain Otsu split (best when the sheet already fills the frame)
  const fallback = evaluate(gray, binarize(gray, otsu), w, h, n, guide);
  if (fallback.ok) return fallback;
  return fallback.marksFound > primary.marksFound ||
    (fallback.marksFound === primary.marksFound && fallback.quality > primary.quality)
    ? fallback
    : primary;
}

function evaluate(
  gray: Uint8Array,
  dark: Uint8Array,
  w: number,
  h: number,
  n: number,
  guide?: GuideRect,
): Detection {
  const blobs = labelBlobs(dark, w, h, gray);
  const minArea = n * 0.0005;
  const maxArea = n * 0.05;
  const candidates: { cx: number; cy: number; w: number; h: number; score: number }[] = [];

  for (const b of blobs) {
    if (b.area < minArea || b.area > maxArea) continue;
    const bw = b.x1 - b.x0 + 1;
    const bh = b.y1 - b.y0 + 1;
    const fill = b.area / (bw * bh);
    if (fill < 0.68) continue; // solid square mark, not text / ruled lines
    const aspect = bw / bh;
    if (aspect < 0.5 || aspect > 2.0) continue;
    if (b.x0 <= 0 || b.y0 <= 0 || b.x1 >= w - 1 || b.y1 >= h - 1) continue;
    candidates.push({ cx: b.cx, cy: b.cy, w: bw, h: bh, score: b.area * fill });
  }

  candidates.sort((a, b) => b.score - a.score);

  const diag = Math.hypot(w, h);
  const minSep = diag * 0.22;
  const picked: Pt[] = [];
  for (const c of candidates) {
    if (picked.length === 4) break;
    const far = picked.every((p) => Math.hypot(p.x - c.cx, p.y - c.cy) > minSep);
    if (far) picked.push({ x: c.cx, y: c.cy });
  }

  const debug = candidates.slice(0, 12).map((c) => ({
    x: c.cx - c.w / 2,
    y: c.cy - c.h / 2,
    w: c.w,
    h: c.h,
    score: c.score,
  }));

  if (picked.length < 4) {
    return { ...EMPTY, marksFound: picked.length, reason: "few-marks", candidates: debug };
  }

  const quad: Quad = orderQuad(picked);
  const area = quadArea(quad);
  const areaRatio = area / n;
  const angleErr = cornerAngleError(quad);

  let alignment = 1;
  if (guide) {
    const expected: Quad = [
      { x: guide.x, y: guide.y },
      { x: guide.x + guide.w, y: guide.y },
      { x: guide.x + guide.w, y: guide.y + guide.h },
      { x: guide.x, y: guide.y + guide.h },
    ];
    const gd = Math.hypot(guide.w, guide.h) || 1;
    let err = 0;
    for (let i = 0; i < 4; i++) {
      err += Math.hypot(quad[i].x - expected[i].x, quad[i].y - expected[i].y) / gd;
    }
    alignment = Math.max(0, Math.min(1, 1 - (err / 4) * 2.6));
  }

  const areaScore = Math.max(0, Math.min(1, (areaRatio - 0.1) / 0.45));
  const angleScore = Math.max(0, 1 - angleErr / 26);
  const quality =
    Math.round(100 * (0.35 * areaScore + 0.3 * angleScore + 0.35 * alignment)) / 100;

  let reason: Detection["reason"] = "ready";
  let ok = true;
  if (areaRatio < 0.14) {
    ok = false;
    reason = "too-small";
  } else if (angleErr > 20) {
    ok = false;
    reason = "bad-angle";
  } else if (guide && alignment < 0.5) {
    ok = false;
    reason = "off-guide";
  }

  return {
    ok,
    points: quad,
    marksFound: 4,
    areaRatio: Math.round(areaRatio * 1000) / 1000,
    quality,
    alignment: Math.round(alignment * 100) / 100,
    reason,
    candidates: debug,
  };
}

/** frame-space quad -> full resolution capture coordinates */
export function scaleQuad(quad: Quad, sx: number, sy: number): Quad {
  return quad.map((p) => ({ x: p.x * sx, y: p.y * sy })) as Quad;
}
