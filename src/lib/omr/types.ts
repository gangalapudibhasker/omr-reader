export type Pt = { x: number; y: number };

export type Quad = [Pt, Pt, Pt, Pt]; // TL, TR, BR, BL

export type GuideRect = { x: number; y: number; w: number; h: number };

export type DetectionReason =
  | "ready"
  | "searching"
  | "few-marks"
  | "too-small"
  | "off-guide"
  | "bad-angle"
  | "unstable";

export type Detection = {
  ok: boolean;
  /** corner points in *frame* pixel space, ordered TL, TR, BR, BL */
  points: Quad | null;
  marksFound: number;
  /** quadrilateral area / frame area */
  areaRatio: number;
  /** 0..1 composite of area, right-angle-ness and guide alignment */
  quality: number;
  /** how far the sheet is from the on-screen guide, 0..1 (1 = perfect) */
  alignment: number;
  reason: DetectionReason;
  /** candidate blobs drawn for debug overlay */
  candidates: { x: number; y: number; w: number; h: number; score: number }[];
};

export type QuestionRead = {
  q: number; // 1-based
  answer: string; // 'A'..'D' | '-' | '*'
  fills: number[]; // 4 fill ratios
  confidence: number; // 0..1
  flag: "ok" | "blank" | "multiple" | "light";
};

export type SheetRead = {
  answers: string; // 100 chars
  fillMatrix: number[][];
  questions: QuestionRead[];
  threshold: number;
  otsu: number;
  /** read from the roll-number bubble grid (APME layout), null if not present */
  roll: string | null;
  rollFills: number[][] | null;
  stats: {
    filled: number;
    blank: number;
    multiple: number;
    light: number;
    avgConfidence: number;
  };
};
