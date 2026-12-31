import * as C from "./layout";

/**
 * Sheet layout registry. The reader, the printable template and the Flutter
 * app ALL read from here, so supporting a new paper format = adding one entry.
 *
 *  - "classic": 2 columns x 50 rows (this repo's original template)
 *  - "apme":     4 columns x 25 rows + 3-digit ROLL NUMBER bubble grid (top right)
 *                — the Andhra Pradesh Class X OMR answer sheet (APME)
 */

export type RollGrid = {
  digits: number; // 3 -> hundreds, tens, ones
  columnX: number[]; // normalised x of each digit column
  labelX: number; // normalised x of the 0-9 labels
  topY: number; // y of digit "0" row
  rowPitchY: number;
  bubbleR: number;
};

export type SheetLayoutDef = {
  id: string;
  name: string;
  sheetCode: string;
  sheetW: number;
  sheetH: number;
  aspect: number;
  totalQuestions: number;
  options: number;
  optionLabels: readonly string[];
  columns: number;
  rowsPerColumn: number;
  cornerMarks: readonly { id: string; cx: number; cy: number }[];
  markSize: number;
  grid: {
    firstRowY: number;
    rowPitchY: number;
    firstBubbleX: number[];
    optionPitchX: number;
    labelX: number[];
    bubbleR: number;
  };
  roll?: RollGrid;
  header: { title: string; subtitle: string; rules: string[] };
};

export const CLASSIC: SheetLayoutDef = {
  id: "classic",
  name: "Classic 2×50 grid",
  sheetCode: C.SHEET_CODE,
  sheetW: C.SHEET_W,
  sheetH: C.SHEET_H,
  aspect: C.SHEET_ASPECT,
  totalQuestions: C.TOTAL_QUESTIONS,
  options: C.OPTIONS_PER_QUESTION,
  optionLabels: C.OPTION_LABELS,
  columns: C.COLUMNS,
  rowsPerColumn: C.ROWS_PER_COLUMN,
  cornerMarks: C.CORNER_MARKS,
  markSize: C.MARK_SIZE,
  grid: {
    firstRowY: C.GRID.firstRowY,
    rowPitchY: C.GRID.rowPitchY,
    firstBubbleX: [...C.GRID.firstBubbleX],
    optionPitchX: C.GRID.optionPitchX,
    labelX: [...C.GRID.labelX],
    bubbleR: C.GRID.bubbleR,
  },
  header: {
    title: "OMR ANSWER SHEET",
    subtitle: "Grade 10 · Mathematics · 100 MCQ · 4 Options",
    rules: C.HEADER.rules,
  },
};

/**
 * APME / Andhra Pradesh Class X sheet, measured from the official template:
 * 4 columns x 25 rows of A-D bubbles, plus a 3-digit roll-number bubble grid.
 */
export const APME: SheetLayoutDef = {
  id: "apme",
  name: "APME Class X · 4×25 + roll bubbles",
  sheetCode: "APME-CLASSX-OMR-2027",
  sheetW: C.SHEET_W,
  sheetH: C.SHEET_H,
  aspect: C.SHEET_ASPECT,
  totalQuestions: 100,
  options: 4,
  optionLabels: C.OPTION_LABELS,
  columns: 4,
  rowsPerColumn: 25,
  cornerMarks: C.CORNER_MARKS,
  markSize: C.MARK_SIZE,
  grid: {
    firstRowY: 0.283,
    rowPitchY: 0.026,
    labelX: [0.062, 0.334, 0.606, 0.878],
    firstBubbleX: [0.108, 0.380, 0.652, 0.900],
    optionPitchX: 0.028,
    bubbleR: C.GRID.bubbleR,
  },
  roll: {
    digits: 3,
    columnX: [0.775, 0.825, 0.875],
    labelX: 0.735,
    topY: 0.060,
    rowPitchY: 0.0135,
    bubbleR: 8.5 / C.SHEET_W,
  },
  header: {
    title: "CLASS X · OMR ANSWER SHEET (100 MCQs)",
    subtitle: "ANDHRA PRADESH STATE BOARD · MATHEMATICS",
    rules: [
      "Fill bubbles completely with a black/blue ball point pen.",
      "Roll number: fill one bubble per digit (001-999) in the top-right grid.",
      "One bubble per question. A double mark is treated as WRONG.",
    ],
  },
};

export const LAYOUTS: Record<string, SheetLayoutDef> = {
  classic: CLASSIC,
  apme: APME,
};

/** default = the APME sheet the teacher actually prints */
export function getLayout(id?: string | null): SheetLayoutDef {
  if (id && LAYOUTS[id]) return LAYOUTS[id];
  return LAYOUTS[process.env.DEFAULT_SHEET_LAYOUT ?? ""] ?? APME;
}

/* ------------------------- geometry helpers ------------------------- */

export function slotForL(layout: SheetLayoutDef, q: number) {
  const idx = q - 1;
  const col = Math.floor(idx / layout.rowsPerColumn);
  const row = idx % layout.rowsPerColumn;
  return { col, row };
}

export function bubbleCenterNormL(layout: SheetLayoutDef, q: number, o: number) {
  const { col, row } = slotForL(layout, q);
  return {
    x: layout.grid.firstBubbleX[col] + o * layout.grid.optionPitchX,
    y: layout.grid.firstRowY + row * layout.grid.rowPitchY,
  };
}

export function rollBubbleCenterL(layout: SheetLayoutDef, digit: number, value: number) {
  const r = layout.roll!;
  return {
    x: r.columnX[digit],
    y: r.topY + value * r.rowPitchY,
  };
}

export function cornerMarksPxL(outW: number, layout: SheetLayoutDef = CLASSIC) {
  const outH = outW / layout.aspect;
  const size = layout.markSize * outW;
  return layout.cornerMarks.map((m) => ({
    id: m.id,
    x: m.cx * outW,
    y: m.cy * outH,
    size,
  }));
}

export function bubbleRadiusPxL(outW: number, layout: SheetLayoutDef = CLASSIC) {
  return layout.grid.bubbleR * outW;
}
