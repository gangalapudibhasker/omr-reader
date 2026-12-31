import { NextResponse } from "next/server";
import { db } from "@/db";
import { scans } from "@/db/schema";
import { sql } from "drizzle-orm";
import { ensureSeed, getActiveKey, synthesiseSheet } from "@/lib/seed";
import { scoreSheet } from "@/lib/scoring";
import { SHEET_CODE, TOTAL_QUESTIONS } from "@/lib/omr/layout";

export const dynamic = "force-dynamic";

/** POST /api/seed — (re)generate a demo class of scanned sheets. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { count?: number; reset?: boolean };
  await ensureSeed();
  const key = await getActiveKey();
  if (!key) return NextResponse.json({ error: "no key" }, { status: 500 });

  if (body.reset) {
    await db.delete(scans).where(sql`true`);
  }

  const existing = await db.select({ roll: scans.rollNumber }).from(scans);
  const taken = new Set(existing.map((e) => e.roll));
  const count = Math.max(1, Math.min(30, Number(body.count ?? 5)));
  const created: string[] = [];

  for (let i = 0; i < count; i++) {
    let roll = "";
    do {
      roll = `10${"ABC"[i % 3]}-${String(11 + Math.floor(Math.random() * 80)).padStart(2, "0")}`;
    } while (taken.has(roll));
    taken.add(roll);

    const skill = 0.3 + Math.random() * 0.65;
    const { answers, fillMatrix } = synthesiseSheet(
      key.answers,
      skill,
      Math.floor(Math.random() * 1_000_000),
    );
    const result = scoreSheet(answers, key.answers);
    const capturedAt = new Date(Date.now() - Math.random() * 36 * 3600_000);
    await db.insert(scans).values({
      rollNumber: roll,
      studentName: `Student ${roll}`,
      className: `10-${"ABC"[i % 3]}`,
      answerKeyId: key.id,
      sheetCode: SHEET_CODE,
      answers,
      fillMatrix,
      correctCount: result.correct,
      wrongCount: result.wrong,
      unansweredCount: result.unanswered,
      ambiguousCount: result.ambiguous,
      score: result.score,
      scorePercent: result.scorePercent,
      avgConfidence: Math.round((0.78 + Math.random() * 0.2) * 100) / 100,
      detectionQuality: Math.round((0.8 + Math.random() * 0.2) * 100) / 100,
      status: Math.random() < 0.25 ? "draft" : "verified",
      captureMode: "camera",
      deviceInfo: "Pixel 8 · Android 15 · Flutter 3.27",
      processingMs: 180 + Math.floor(Math.random() * 260),
      capturedAt,
      verifiedAt: capturedAt,
      syncedAt: capturedAt,
    });
    created.push(roll);
  }

  return NextResponse.json({ created, count: created.length, totalQuestions: TOTAL_QUESTIONS });
}
