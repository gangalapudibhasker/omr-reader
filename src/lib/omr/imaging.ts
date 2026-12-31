import type { Pt, Quad } from "./types";

/* ------------------------------------------------------------------ *
 * Low level image primitives.
 * These are 1:1 ports of the OpenCV calls used in the Flutter build:
 *   cvtColor(RGB2GRAY) -> grayFrom()
 *   threshold(OTSU)    -> otsuThreshold() / binarize()
 *   getPerspectiveTransform + warpPerspective -> homography()/warpPerspective()
 * ------------------------------------------------------------------ */

export function grayFrom(data: Uint8ClampedArray | Uint8Array, count: number) {
  const gray = new Uint8Array(count);
  for (let i = 0, p = 0; i < count; i++, p += 4) {
    // ITU-R BT.601 luma, integer math (matches OpenCV RGB2GRAY closely)
    gray[i] =
      (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
  }
  return gray;
}

export function otsuThreshold(gray: Uint8Array): number {
  const hist = new Int32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const total = gray.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let threshold = 127;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxVar) {
      maxVar = between;
      threshold = t;
    }
  }
  return threshold;
}

/** 1 = dark (ink), 0 = paper */
export function binarize(gray: Uint8Array, threshold: number) {
  const out = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i++) out[i] = gray[i] < threshold ? 1 : 0;
  return out;
}

export function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)));
  return s[idx];
}

/* --------------------------- homography --------------------------- */

function solve8x8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    let best = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > best) {
        best = v;
        pivot = r;
      }
    }
    if (best < 1e-9) return null;
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }
    const div = M[col][col];
    for (let c = col; c <= n; c++) M[col][c] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      if (f === 0) continue;
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

/** DLT homography (3x3, row major) mapping `from` -> `to`. */
export function homography(from: Quad | Pt[], to: Quad | Pt[]): number[] | null {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i];
    const X = to[i].x;
    const Y = to[i].y;
    A.push([x, y, 1, 0, 0, 0, -X * x, -X * y]);
    b.push(X);
    A.push([0, 0, 0, x, y, 1, -Y * x, -Y * y]);
    b.push(Y);
  }
  const h = solve8x8(A, b);
  if (!h) return null;
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function applyHomography(H: number[], p: Pt): Pt {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  if (Math.abs(w) < 1e-9) return { x: 0, y: 0 };
  return {
    x: (H[0] * p.x + H[1] * p.y + H[2]) / w,
    y: (H[3] * p.x + H[4] * p.y + H[5]) / w,
  };
}

/**
 * Perspective correction: `quad` are the four detected sheet corners in the
 * SOURCE image (TL, TR, BR, BL). Returns a rectified ImageData of outW x outH.
 * Inverse mapping + bilinear sampling == cv::warpPerspective(INTER_LINEAR).
 */
export function warpPerspective(
  src: ImageData,
  quad: Quad,
  outW: number,
  outH: number,
): ImageData | null {
  const dst: Quad = [
    { x: 0, y: 0 },
    { x: outW - 1, y: 0 },
    { x: outW - 1, y: outH - 1 },
    { x: 0, y: outH - 1 },
  ];
  return warpRegion(src, fullQuad(src.width, src.height), dst, outW, outH);
}

export function fullQuad(w: number, h: number): Quad {
  return [
    { x: 0, y: 0 },
    { x: w - 1, y: 0 },
    { x: w - 1, y: h - 1 },
    { x: 0, y: h - 1 },
  ];
}

/**
 * General warp: map an arbitrary source quad onto an arbitrary destination
 * quad inside an outW x outH canvas. Used both for rectifying a capture and
 * for synthesising realistic demo frames.
 */
export function warpRegion(
  src: ImageData,
  srcQuad: Quad,
  dstQuad: Quad,
  outW: number,
  outH: number,
  bg?: ImageData,
): ImageData | null {
  const unit: Quad = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  const toSrc = homography(unit, srcQuad);
  const fromDst = homography(dstQuad, unit);
  if (!toSrc || !fromDst) return null;
  // destination pixel -> unit square -> source pixel
  const H: number[] = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      H.push(
        toSrc[r * 3] * fromDst[c] +
          toSrc[r * 3 + 1] * fromDst[3 + c] +
          toSrc[r * 3 + 2] * fromDst[6 + c],
      );
    }
  }

  const out = new ImageData(new Uint8ClampedArray(outW * outH * 4), outW, outH);
  const s = src.data;
  const sw = src.width;
  const sh = src.height;
  const d = out.data;

  if (bg && bg.width === outW && bg.height === outH) {
    d.set(bg.data);
  } else {
    for (let i = 3; i < d.length; i += 4) d[i] = 255;
  }

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const w = H[6] * x + H[7] * y + H[8];
      if (Math.abs(w) < 1e-9) continue;
      const sx = (H[0] * x + H[1] * y + H[2]) / w;
      const sy = (H[3] * x + H[4] * y + H[5]) / w;
      if (sx < 0 || sy < 0 || sx > sw - 1.001 || sy > sh - 1.001) continue;

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + sw * 4;
      const i11 = i01 + 4;

      const di = (y * outW + x) * 4;
      for (let c = 0; c < 3; c++) {
        const top = s[i00 + c] * (1 - fx) + s[i10 + c] * fx;
        const bot = s[i01 + c] * (1 - fx) + s[i11 + c] * fx;
        d[di + c] = top * (1 - fy) + bot * fy;
      }
      d[di + 3] = 255;
    }
  }
  return out;
}

export function orderQuad(points: Pt[]): Quad {
  const bySum = [...points].sort((a, b) => a.x + a.y - (b.x + b.y));
  const tl = bySum[0];
  const br = bySum[bySum.length - 1];
  const middle = bySum.slice(1, -1);
  const tr = middle[0].x >= middle[1].x ? middle[0] : middle[1];
  const bl = middle[0].x >= middle[1].x ? middle[1] : middle[0];
  return [tl, tr, br, bl];
}

export function quadArea(q: Pt[]): number {
  let a = 0;
  for (let i = 0; i < q.length; i++) {
    const j = (i + 1) % q.length;
    a += q[i].x * q[j].y - q[j].x * q[i].y;
  }
  return Math.abs(a) / 2;
}

/** mean absolute deviation from 90 degrees, in degrees */
export function cornerAngleError(q: Quad): number {
  let total = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[(i + 3) % 4];
    const b = q[i];
    const c = q[(i + 1) % 4];
    const v1 = { x: a.x - b.x, y: a.y - b.y };
    const v2 = { x: c.x - b.x, y: c.y - b.y };
    const dot = v1.x * v2.x + v1.y * v2.y;
    const m = Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y) || 1;
    const deg = (Math.acos(Math.max(-1, Math.min(1, dot / m))) * 180) / Math.PI;
    total += Math.abs(deg - 90);
  }
  return total / 4;
}
