import { db } from "@/db";
import { answerKeys, scans } from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import { SHEET_CODE, TOTAL_QUESTIONS } from "./omr/layout";
import { scoreSheet } from "./scoring";

/**
 * Idempotent bootstrap so the preview always has a live answer key and a
 * realistic set of previously scanned sheets on the dashboard.
 */

function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export const DEFAULT_KEY_ANSWERS = (() => {
  const rnd = lcg(20260214);
  let out = "";
  for (let i = 0; i < TOTAL_QUESTIONS; i++) out += "ABCD"[Math.floor(rnd() * 4)];
  return out;
})();

const SAMPLE_STUDENTS: { roll: string; name: string; cls: string; skill: number }[] = [
  { roll: "10A-01", name: "Aarav Sharma", cls: "10-A", skill: 0.93 },
  { roll: "10A-02", name: "Diya Patel", cls: "10-A", skill: 0.86 },
  { roll: "10A-03", name: "Kabir Nair", cls: "10-A", skill: 0.74 },
  { roll: "10A-04", name: "Meera Iyer", cls: "10-A", skill: 0.68 },
  { roll: "10A-05", name: "Rohan Verma", cls: "10-A", skill: 0.55 },
  { roll: "10B-06", name: "Sara Khan", cls: "10-B", skill: 0.81 },
  { roll: "10B-07", name: "Vihaan Rao", cls: "10-B", skill: 0.62 },
  { roll: "10B-08", name: "Ananya Bose", cls: "10-B", skill: 0.44 },
  { roll: "10B-09", name: "Ishaan Gupta", cls: "10-B", skill: 0.37 },
  { roll: "10C-10", name: "Nisha Menon", cls: "10-C", skill: 0.79 },
];

function synthesiseSheet(key: string, skill: number, seed: number) {
  const rnd = lcg(seed);
  let answers = "";
  const fillMatrix: number[][] = [];
  for (let i = 0; i < TOTAL_QUESTIONS; i++) {
    const correct = key[i];
    const roll = rnd();
    let pick: string;
    if (roll < skill) pick = correct;
    else if (roll < skill + (1 - skill) * 0.25) {
      const others = "ABCD".split("").filter((c) => c !== correct);
      pick = others[Math.floor(rnd() * 3)];
    } else if (roll < skill + (1 - skill) * 0.25 + 0.05) {
      pick = "*"; // double mark
    } else {
      pick = "-"; // left blank
    }
    answers += pick;

    const row: number[] = [];
    for (let o = 0; o < 4; o++) {
      const label = "ABCD"[o];
      let v = 0.06 + rnd() * 0.12; // empty bubble ring
      if (pick === label) v = 0.58 + rnd() * 0.3;
      if (pick === "*" && (label === correct || rnd() < 0.5)) v = 0.55 + rnd() * 0.3;
      row.push(Math.round(v * 1000) / 1000);
    }
    fillMatrix.push(row);
  }
  return { answers, fillMatrix };
}

let seedPromise: Promise<void> | null = null;

async function doSeed() {
  const existing = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(answerKeys);
  if ((existing[0]?.count ?? 0) > 0) return;

  const [key] = await db
    .insert(answerKeys)
    .values({
      name: "Grade 10 Maths · Term 2 (Master Key)",
      examTitle: "Term 2 Mathematics — 100 MCQ",
      subject: "Mathematics",
      gradeLevel: "Grade 10",
      sheetCode: SHEET_CODE,
      totalQuestions: TOTAL_QUESTIONS,
      optionsPerQuestion: 4,
      answers: DEFAULT_KEY_ANSWERS,
      correctMark: 1,
      negativeMark: 0,
      isActive: true,
      createdBy: "teacher@achool.local",
    })
    .returning();

  const rows = SAMPLE_STUDENTS.map((s, i) => {
    const { answers, fillMatrix } = synthesiseSheet(key.answers, s.skill, 1000 + i * 977);
    const score = scoreSheet(answers, key.answers);
    const hoursAgo = 2 + i * 5;
    const capturedAt = new Date(Date.now() - hoursAgo * 3600_000);
    return {
      rollNumber: s.roll,
      studentName: s.name,
      className: s.cls,
      answerKeyId: key.id,
      sheetCode: SHEET_CODE,
      answers,
      fillMatrix,
      correctCount: score.correct,
      wrongCount: score.wrong,
      unansweredCount: score.unanswered,
      ambiguousCount: score.ambiguous,
      score: score.score,
      scorePercent: score.scorePercent,
      avgConfidence: Math.round((0.82 + (i % 4) * 0.04) * 100) / 100,
      detectionQuality: Math.round((0.86 + (i % 3) * 0.045) * 100) / 100,
      status: "verified" as const,
      captureMode: "camera" as const,
      deviceInfo: "Pixel 8 · Android 15 · Flutter 3.27",
      processingMs: 210 + i * 37,
      capturedAt,
      verifiedAt: capturedAt,
      syncedAt: capturedAt,
    };
  });

  await db.insert(scans).values(rows);
}

export function ensureSeed(): Promise<void> {
  if (!seedPromise) {
    seedPromise = doSeed().catch((err) => {
      seedPromise = null;
      console.error("[seed] failed", err);
    });
  }
  return seedPromise;
}

export async function getActiveKey() {
  await ensureSeed();
  const rows = await db
    .select()
    .from(answerKeys)
    .orderBy(sql`${answerKeys.isActive} desc`, sql`${answerKeys.updatedAt} desc`)
    .limit(1);
  return rows[0] ?? null;
}

export async function listKeys() {
  await ensureSeed();
  return db
    .select()
    .from(answerKeys)
    .orderBy(sql`${answerKeys.createdAt} desc`);
}

export { synthesiseSheet };
export const _eq = eq;
