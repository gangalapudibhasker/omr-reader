import { CLASSIC, getLayout, type SheetLayoutDef } from "./layouts";
import { fullQuad, warpRegion } from "./imaging";
import { renderSheetToImageData } from "./renderSheet";
import type { Quad } from "./types";

/**
 * Synthesises a realistic "camera frame" of the OMR sheet so the full
 * detection -> warp -> bubble-read pipeline can be demonstrated without a
 * physical printout (also the Flutter widget-test fixture generator).
 */

export type DemoCapture = {
  frame: ImageData;
  quad: Quad;
  width: number;
  height: number;
  answers: string;
  roll: string | null;
  layoutId: string;
};

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** random answer sheet with a realistic mix of blanks / light / double marks */
function randomFills(rnd: () => number, n: number, density = 0.86) {
  const fills: number[][] = [];
  let answers = "";
  for (let q = 0; q < n; q++) {
    const row: number[] = [];
    const roll = rnd();
    let pick = -1;
    if (roll < density) pick = Math.floor(rnd() * 4);
    const double = rnd() < 0.02;
    for (let o = 0; o < 4; o++) {
      let v = 0.05 + rnd() * 0.1;
      if (o === pick) v = 0.6 + rnd() * 0.32;
      if (double && o !== pick && rnd() < 0.5) v = 0.55 + rnd() * 0.3;
      if (rnd() < 0.03) v = 0.2 + rnd() * 0.12;
      row.push(Math.round(v * 1000) / 1000);
    }
    fills.push(row);
    answers += pick >= 0 && !double ? "ABCD"[pick] : double ? "*" : "-";
  }
  return { fills, answers };
}

export function makeDemoCapture(opts: {
  frameW?: number;
  sheetW?: number;
  jitter?: number;
  seed?: number;
  layout?: SheetLayoutDef;
} = {}): DemoCapture | null {
  const layout = opts.layout ?? CLASSIC;
  const frameW = opts.frameW ?? 1100;
  const frameH = Math.round(frameW * 0.78);
  const seed = opts.seed ?? Math.floor(Math.random() * 1_000_000);
  const rnd = mulberry(seed);

  const { fills, answers } = randomFills(rnd, layout.totalQuestions);

  // roll number grid (APME): pick one digit per column
  let roll: string | null = null;
  let rollFills: number[][] | null = null;
  if (layout.roll) {
    rollFills = [];
    roll = "";
    for (let d = 0; d < layout.roll.digits; d++) {
      const digit = Math.floor(rnd() * 10);
      roll += String(digit);
      const col: number[] = [];
      for (let v = 0; v <= 9; v++) col.push(v === digit ? 0.62 + rnd() * 0.3 : 0.06 + rnd() * 0.08);
      rollFills.push(col);
    }
  }

  const sheetW = opts.sheetW ?? 620;
  const sheet = renderSheetToImageData(sheetW, {
    fills,
    rollFills,
    rollNumber: roll ?? undefined,
    studentName: "",
    className: "X",
    layout,
  });
  if (!sheet) return null;

  // desk background: warm grey gradient + speckle noise + vignette
  const bg = new ImageData(frameW, frameH);
  for (let y = 0; y < frameH; y++) {
    for (let x = 0; x < frameW; x++) {
      const i = (y * frameW + x) * 4;
      const g = 96 + (y / frameH) * 26 + Math.sin(x / 46) * 4 + (rnd() - 0.5) * 16;
      const vx = (x / frameW - 0.5) * 2;
      const vy = (y / frameH - 0.5) * 2;
      const vig = 1 - 0.35 * (vx * vx + vy * vy);
      const v = Math.max(24, Math.min(210, g * vig));
      bg.data[i] = v * 1.02;
      bg.data[i + 1] = v * 0.99;
      bg.data[i + 2] = v * 0.94;
      bg.data[i + 3] = 255;
    }
  }

  const sheetH = Math.round(frameH * 0.88);
  const sheetWf = Math.round(sheetH * layout.aspect);
  const cx = frameW / 2 + (rnd() - 0.5) * frameW * 0.06;
  const cy = frameH / 2 + (rnd() - 0.5) * frameH * 0.04;
  const j = opts.jitter ?? 0.035;
  const corner = (dx: number, dy: number) => ({
    x: cx + (dx * sheetWf) / 2 + (rnd() - 0.5) * sheetWf * j,
    y: cy + (dy * sheetH) / 2 + (rnd() - 0.5) * sheetH * j,
  });
  const quad: Quad = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];

  const frame = warpRegion(sheet.imageData, fullQuad(sheetW, sheet.imageData.height), quad, frameW, frameH, bg);
  if (!frame) return null;

  return { frame, quad, width: frameW, height: frameH, answers, roll, layoutId: layout.id };
}

export { getLayout };
