import { NextResponse } from "next/server";
import { db } from "@/db";
import { scans } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getActiveKey } from "@/lib/seed";
import { scoreSheet } from "@/lib/scoring";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** POST = lock the sheet: score against the master key and mark it verified. */
export async function POST(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const key = await getActiveKey();
  if (!key) {
    return NextResponse.json({ error: "No active answer key" }, { status: 409 });
  }
  const [row] = await db.select().from(scans).where(eq(scans.id, id)).limit(1);
  if (!row) return NextResponse.json({ error: "not found" }, { status: 404 });

  const result = scoreSheet(row.answers, key.answers, {
    correctMark: key.correctMark,
    negativeMark: key.negativeMark,
  });

  const [updated] = await db
    .update(scans)
    .set({
      answerKeyId: key.id,
      correctCount: result.correct,
      wrongCount: result.wrong,
      unansweredCount: result.unanswered,
      ambiguousCount: result.ambiguous,
      score: result.score,
      scorePercent: result.scorePercent,
      status: "verified",
      verifiedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(scans.id, id))
    .returning();

  return NextResponse.json({ scan: updated, scored: result, key: key.name });
}
