import { BLANK, MULTIPLE, TOTAL_QUESTIONS } from "./omr/layout";

export type ScoreResult = {
  correct: number;
  wrong: number;
  unanswered: number;
  ambiguous: number;
  score: number;
  maxScore: number;
  scorePercent: number;
  /** per question: 1 correct, 0 wrong, -1 blank */
  map: number[];
};

export function isAnswerChar(c: string | undefined) {
  return c === "A" || c === "B" || c === "C" || c === "D";
}

export function scoreSheet(
  answers: string,
  key: string,
  opts: { correctMark?: number; negativeMark?: number } = {},
): ScoreResult {
  const correctMark = opts.correctMark ?? 1;
  const negativeMark = opts.negativeMark ?? 0;
  const map: number[] = [];
  let correct = 0;
  let wrong = 0;
  let unanswered = 0;
  let ambiguous = 0;

  for (let i = 0; i < TOTAL_QUESTIONS; i++) {
    const a = answers[i] ?? BLANK;
    const k = key[i] ?? BLANK;
    if (a === MULTIPLE) {
      ambiguous++;
      wrong++;
      map.push(0);
    } else if (!isAnswerChar(a)) {
      unanswered++;
      map.push(-1);
    } else if (a === k) {
      correct++;
      map.push(1);
    } else {
      wrong++;
      map.push(0);
    }
  }

  const score = correct * correctMark - wrong * negativeMark;
  const maxScore = TOTAL_QUESTIONS * correctMark;
  return {
    correct,
    wrong,
    unanswered,
    ambiguous,
    score: Math.round(score * 100) / 100,
    maxScore,
    scorePercent: maxScore ? Math.round((score / maxScore) * 1000) / 10 : 0,
    map,
  };
}

export type QuestionStat = {
  q: number;
  key: string;
  attempted: number;
  correct: number;
  accuracy: number;
  distribution: number[]; // A,B,C,D
  blank: number;
  multiple: number;
  difficulty: "easy" | "medium" | "hard";
};

export function questionAnalysis(
  attempts: string[],
  key: string,
): QuestionStat[] {
  const total = attempts.length || 1;
  const out: QuestionStat[] = [];
  for (let i = 0; i < TOTAL_QUESTIONS; i++) {
    const dist = [0, 0, 0, 0];
    let correct = 0;
    let attempted = 0;
    let blank = 0;
    let multiple = 0;
    for (const a of attempts) {
      const c = a[i] ?? BLANK;
      if (c === MULTIPLE) {
        multiple++;
        attempted++;
      } else if (isAnswerChar(c)) {
        attempted++;
        dist["ABCD".indexOf(c)]++;
        if (c === key[i]) correct++;
      } else {
        blank++;
      }
    }
    const accuracy = Math.round((correct / total) * 1000) / 10;
    out.push({
      q: i + 1,
      key: key[i] ?? BLANK,
      attempted,
      correct,
      accuracy,
      distribution: dist,
      blank,
      multiple,
      difficulty: accuracy >= 70 ? "easy" : accuracy >= 40 ? "medium" : "hard",
    });
  }
  return out;
}

/**
 * Dense ranking (1, 1, 2, 3): equal scores share a rank and no rank is
 * skipped. Within a tie, rows are ordered by correctCount, then scan time.
 */
export function rankRows<T extends { scorePercent: number; correctCount: number; capturedAt?: string | Date }>(
  rows: T[],
): (T & { rank: number })[] {
  const sorted = [...rows].sort((a, b) => {
    if (b.scorePercent !== a.scorePercent) return b.scorePercent - a.scorePercent;
    if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
    const ta = a.capturedAt ? new Date(a.capturedAt).getTime() : 0;
    const tb = b.capturedAt ? new Date(b.capturedAt).getTime() : 0;
    return ta - tb;
  });
  let rank = 0;
  let prev: number | null = null;
  return sorted.map((r) => {
    if (prev === null || r.scorePercent !== prev) {
      rank++;
      prev = r.scorePercent;
    }
    return { ...r, rank };
  });
}

/** Award labels for the podium: 1st / 2nd / 3rd Award, then plain rank. */
export function awardFor(rank: number): string {
  if (rank === 1) return "🥇 1st Award";
  if (rank === 2) return "🥈 2nd Award";
  if (rank === 3) return "🥉 3rd Award";
  return `#${rank}`;
}

export function gradeFromPercent(p: number) {
  if (p >= 90) return { grade: "A1", remark: "Outstanding" };
  if (p >= 80) return { grade: "A2", remark: "Excellent" };
  if (p >= 70) return { grade: "B1", remark: "Very good" };
  if (p >= 60) return { grade: "B2", remark: "Good" };
  if (p >= 50) return { grade: "C1", remark: "Above average" };
  if (p >= 40) return { grade: "C2", remark: "Average" };
  if (p >= 33) return { grade: "D", remark: "Needs support" };
  return { grade: "E", remark: "Remedial" };
}
