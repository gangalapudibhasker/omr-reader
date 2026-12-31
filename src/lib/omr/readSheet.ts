import { BLANK, MULTIPLE } from "./layout";
import {
  bubbleCenterNormL,
  CLASSIC,
  rollBubbleCenterL,
  type SheetLayoutDef,
} from "./layouts";
import { grayFrom, median, otsuThreshold, percentile } from "./imaging";
import type { QuestionRead, SheetRead } from "./types";

/**
 * Bubble extraction on the RECTIFIED (cropped + deskewed) sheet image.
 * Works for ANY layout in `layouts.ts` — classic 2x50 or APME 4x25 with a
 * roll-number bubble grid.
 *
 * Flutter equivalent (OpenCV):
 *   for each of the N x 4 ROIs:
 *     cv::threshold(roi, roi, 0, 255, THRESH_BINARY_INV | THRESH_OTSU);
 *     cv::Mat mask; cv::circle(...); roi.copyTo(roi, mask);
 *     double fill = cv::countNonZero(roi) / (double)roi.total();
 *
 * The fill threshold is derived adaptively from the whole sheet
 * (median = empty bubbles, p92 = filled bubbles), so it survives bad
 * lighting, cheap paper and different pens.
 */

export type ReadOptions = {
  innerFactor?: number;
  minFill?: number;
};

/** measure the fill ratio of a circular ROI centred at (cx, cy) */
function measureFill(
  gray: Uint8Array,
  W: number,
  H: number,
  cx: number,
  cy: number,
  sampleR: number,
  inkLevel: number,
): number {
  const x0 = Math.max(0, Math.floor(cx - sampleR));
  const x1 = Math.min(W - 1, Math.ceil(cx + sampleR));
  const y0 = Math.max(0, Math.floor(cy - sampleR));
  const y1 = Math.min(H - 1, Math.ceil(cy + sampleR));
  const r2 = sampleR * sampleR;
  let dark = 0;
  let total = 0;
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    const base = y * W;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      if (dx * dx + dy * dy > r2) continue;
      total++;
      if (gray[base + x] < inkLevel) dark++;
    }
  }
  return total ? dark / total : 0;
}

export function readSheet(
  warped: ImageData,
  opts: ReadOptions = {},
  layout: SheetLayoutDef = CLASSIC,
): SheetRead {
  const innerFactor = opts.innerFactor ?? 0.82;
  const W = warped.width;
  const H = warped.height;
  const gray = grayFrom(warped.data, W * H);
  const otsu = otsuThreshold(gray);
  const inkLevel = Math.max(70, Math.round(otsu * 1.02));

  const bubbleR = Math.max(3, layout.grid.bubbleR * W);
  const sampleR = bubbleR * innerFactor;
  const N = layout.totalQuestions;
  const O = layout.options;

  const fillMatrix: number[][] = [];
  for (let q = 1; q <= N; q++) {
    const row: number[] = [];
    for (let o = 0; o < O; o++) {
      const c = bubbleCenterNormL(layout, q, o);
      row.push(measureFill(gray, W, H, c.x * W, c.y * H, sampleR, inkLevel));
    }
    fillMatrix.push(row);
  }

  // ---- adaptive decision threshold -------------------------------------
  const flat = fillMatrix.flat();
  const emptyLevel = median(flat);
  const filledLevel = percentile(flat, 0.93);
  const spread = Math.max(0, filledLevel - emptyLevel);
  const threshold = opts.minFill ?? emptyLevel + Math.max(0.1, spread * 0.42);
  const lightThreshold = threshold * 0.66;

  const questions: QuestionRead[] = [];
  let filledCount = 0;
  let blankCount = 0;
  let multipleCount = 0;
  let lightCount = 0;
  let confSum = 0;
  let answers = "";

  for (let i = 0; i < N; i++) {
    const fills = fillMatrix[i];
    const marked: number[] = [];
    let best = -1;
    let bestVal = 0;
    let second = 0;
    for (let o = 0; o < fills.length; o++) {
      if (fills[o] > bestVal) {
        second = bestVal;
        bestVal = fills[o];
        best = o;
      } else if (fills[o] > second) {
        second = fills[o];
      }
      if (fills[o] >= threshold) marked.push(o);
    }

    let answer: string;
    let flag: QuestionRead["flag"];
    let confidence: number;

    if (marked.length === 1) {
      answer = layout.optionLabels[marked[0]];
      const margin = Math.max(0.0001, bestVal - second);
      confidence = Math.min(1, 0.45 + margin * 1.8);
      flag = bestVal < threshold * 1.25 ? "light" : "ok";
      if (flag === "light") lightCount++;
      filledCount++;
    } else if (marked.length === 0) {
      answer = BLANK;
      flag = "blank";
      confidence = bestVal >= lightThreshold ? 0.4 : 0.95;
      blankCount++;
      if (bestVal >= lightThreshold) lightCount++;
    } else {
      answer = MULTIPLE;
      flag = "multiple";
      confidence = 0.55;
      multipleCount++;
    }

    confSum += confidence;
    answers += answer;
    questions.push({
      q: i + 1,
      answer,
      fills: fills.map((f) => Math.round(f * 1000) / 1000),
      confidence: Math.round(confidence * 100) / 100,
      flag,
    });
  }

  // ---- roll number bubble grid (APME) ------------------------------------
  let roll: string | null = null;
  let rollFills: number[][] | null = null;
  if (layout.roll) {
    const r = layout.roll;
    const rollSampleR = Math.max(2, r.bubbleR * W * innerFactor);
    rollFills = [];
    let rollStr = "";
    for (let d = 0; d < r.digits; d++) {
      const col: number[] = [];
      let bestDigit = 0;
      let bestFill = -1;
      for (let v = 0; v <= 9; v++) {
        const c = rollBubbleCenterL(layout, d, v);
        const f = measureFill(gray, W, H, c.x * W, c.y * H, rollSampleR, inkLevel);
        col.push(Math.round(f * 1000) / 1000);
        if (f > bestFill) {
          bestFill = f;
          bestDigit = v;
        }
      }
      // a digit column whose best fill is below the light threshold = not bubbled
      rollStr += bestFill >= lightThreshold ? String(bestDigit) : "0";
      rollFills.push(col);
    }
    roll = rollStr;
  }

  return {
    answers,
    fillMatrix: fillMatrix.map((row) => row.map((v) => Math.round(v * 1000) / 1000)),
    questions,
    threshold: Math.round(threshold * 1000) / 1000,
    otsu: inkLevel,
    roll,
    rollFills,
    stats: {
      filled: filledCount,
      blank: blankCount,
      multiple: multipleCount,
      light: lightCount,
      avgConfidence: Math.round((confSum / N) * 100) / 100,
    },
  };
}

/** Draw the reading result back on top of the rectified image (audit view). */
export function drawReadOverlay(
  ctx: CanvasRenderingContext2D,
  read: SheetRead,
  W: number,
  H: number,
  layout: SheetLayoutDef = CLASSIC,
) {
  const bubbleR = layout.grid.bubbleR * W;
  ctx.save();
  ctx.lineWidth = Math.max(1.5, W / 500);
  ctx.textBaseline = "middle";
  for (const q of read.questions) {
    for (let o = 0; o < layout.options; o++) {
      const c = bubbleCenterNormL(layout, q.q, o);
      const x = c.x * W;
      const y = c.y * H;
      const fill = q.fills[o];
      const isMarked = q.answer === layout.optionLabels[o];
      ctx.beginPath();
      ctx.arc(x, y, bubbleR * 1.12, 0, Math.PI * 2);
      if (isMarked) {
        ctx.strokeStyle = q.flag === "light" ? "#fbbf24" : "#22c55e";
      } else if (q.flag === "multiple" && fill >= read.threshold) {
        ctx.strokeStyle = "#ef4444";
      } else {
        ctx.strokeStyle = "rgba(148,163,184,0.55)";
      }
      ctx.stroke();
    }
  }
  // roll grid overlay
  if (layout.roll && read.rollFills) {
    const r = layout.roll;
    const rr = r.bubbleR * W;
    ctx.font = `600 ${Math.round(W / 90)}px ui-monospace, monospace`;
    for (let d = 0; d < r.digits; d++) {
      for (let v = 0; v <= 9; v++) {
        const c = rollBubbleCenterL(layout, d, v);
        const x = c.x * W;
        const y = c.y * H;
        const marked = read.roll?.[d] === String(v);
        ctx.beginPath();
        ctx.arc(x, y, rr * 1.25, 0, Math.PI * 2);
        ctx.strokeStyle = marked ? "#22d3ee" : "rgba(148,163,184,0.4)";
        ctx.lineWidth = marked ? 3 : 1.5;
        ctx.stroke();
        if (marked) {
          ctx.fillStyle = "#22d3ee";
          ctx.textAlign = "center";
          ctx.fillText(String(v), x, y + rr * 2.1);
        }
      }
    }
  }
  ctx.restore();
}

