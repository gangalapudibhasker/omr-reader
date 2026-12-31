/**
 * SINGLE SOURCE OF TRUTH for the OMR sheet geometry.
 *
 * Both the printable sheet renderer (`SheetTemplate.tsx`) and the bubble
 * reader (`readSheet.ts`) use these numbers, so the Flutter port only needs
 * to copy this one file into Dart (`omr_sheet_layout.dart`) and the same
 * template + reader will agree pixel for pixel.
 *
 * Reference resolution = A4 portrait @ 150 dpi.
 * All layout values are expressed in *normalised* sheet coordinates
 * (x: 0..1 of width, y: 0..1 of height) so the reader is resolution
 * independent after the perspective warp.
 */

export const SHEET_W = 1240;
export const SHEET_H = 1754;
export const SHEET_ASPECT = SHEET_W / SHEET_H;

export const TOTAL_QUESTIONS = 100;
export const OPTIONS_PER_QUESTION = 4;
export const OPTION_LABELS = ["A", "B", "C", "D"] as const;
export const COLUMNS = 2;
export const ROWS_PER_COLUMN = TOTAL_QUESTIONS / COLUMNS; // 50
export const SHEET_CODE = "MATH10-OMR-V1";

/** The four auto-detectable registration marks (solid black squares). */
export const CORNER_MARKS = [
  { id: "tl", cx: 0.062, cy: 0.045 },
  { id: "tr", cx: 0.938, cy: 0.045 },
  { id: "br", cx: 0.938, cy: 0.955 },
  { id: "bl", cx: 0.062, cy: 0.955 },
] as const;

/** mark size, normalised against sheet *width* so it stays square in px */
export const MARK_SIZE = 70 / SHEET_W; // ~0.0565 -> 70px @1240 -> 12mm @150dpi

export const GRID = {
  /** y of the first row centre and the vertical pitch between rows */
  firstRowY: 0.186,
  rowPitchY: 0.0148,
  /** x of the first bubble centre in each column + horizontal pitch */
  firstBubbleX: [0.166, 0.666] as const,
  optionPitchX: 30 / SHEET_W,
  /** x of the printed question number in each column */
  labelX: [0.124, 0.624] as const,
  /** bubble radius, normalised against sheet width (stays circular) */
  bubbleR: 10.5 / SHEET_W,
} as const;

export type Slot = { col: number; row: number };

/** question number (1-based) -> column / row inside the grid */
export function slotFor(q: number): Slot {
  const idx = q - 1;
  return {
    col: idx < ROWS_PER_COLUMN ? 0 : 1,
    row: idx < ROWS_PER_COLUMN ? idx : idx - ROWS_PER_COLUMN,
  };
}

/** normalised centre of a bubble: q is 1-based, o is 0-based (A..D) */
export function bubbleCenterNorm(q: number, o: number) {
  const { col, row } = slotFor(q);
  return {
    x: GRID.firstBubbleX[col] + o * GRID.optionPitchX,
    y: GRID.firstRowY + row * GRID.rowPitchY,
  };
}

/** centre in sheet pixels at an arbitrary output width (height derived) */
export function bubbleCenterPx(q: number, o: number, outW = SHEET_W) {
  const c = bubbleCenterNorm(q, o);
  return { x: c.x * outW, y: c.y * (outW / SHEET_ASPECT) };
}

/** bubble radius in pixels for a given output width */
export function bubbleRadiusPx(outW = SHEET_W) {
  return GRID.bubbleR * outW;
}

/** corner mark centres/size in pixels for a given output width */
export function cornerMarksPx(outW = SHEET_W) {
  const outH = outW / SHEET_ASPECT;
  const size = MARK_SIZE * outW;
  return CORNER_MARKS.map((m) => ({
    id: m.id,
    x: m.cx * outW,
    y: m.cy * outH,
    size,
  }));
}

export const HEADER = {
  title: "OMR ANSWER SHEET",
  subtitle: "Grade 10 · Mathematics · 100 MCQ · 4 Options",
  rules: [
    "Use a BLACK or BLUE ball point pen only. Fill the bubble completely.",
    "Do not fold, staple or write outside the boxes. No correction fluid.",
    "One bubble per question. A double mark is treated as WRONG.",
  ],
};

export const BLANK = "-";
export const MULTIPLE = "*";

export function isValidAnswerChar(c: string) {
  return c === "A" || c === "B" || c === "C" || c === "D";
}

export function emptyAnswers(len = TOTAL_QUESTIONS) {
  return BLANK.repeat(len);
}
