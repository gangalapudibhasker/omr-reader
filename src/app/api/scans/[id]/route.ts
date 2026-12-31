import { NextResponse } from "next/server";
import { db } from "@/db";
import { scans } from "@/db/schema";
import { eq } from "drizzle-orm";
import { TOTAL_QUESTIONS } from "@/lib/omr/layout";
import { getActiveKey } from "@/lib/seed";
import { scoreSheet } from "@/lib/scoring";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const [row] = await db.select().from(scans).where(eq(scans.id, id)).limit(1);
  if (!row) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ scan: row });
}

/** PATCH = teacher correction from the Verification screen */
export async function PATCH(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const [current] = await db.select().from(scans).where(eq(scans.id, id)).limit(1);
  if (!current) return NextResponse.json({ error: "not found" }, { status: 404 });

  const key = await getActiveKey();
  const patch: Partial<typeof scans.$inferInsert> = { updatedAt: new Date() };

  if (typeof body.answers === "string") {
    patch.answers = body.answers
      .toUpperCase()
      .replace(/[^ABCD*]/g, "-")
      .padEnd(TOTAL_QUESTIONS, "-")
      .slice(0, TOTAL_QUESTIONS);
  }
  if (typeof body.rollNumber === "string") patch.rollNumber = body.rollNumber.trim();
  if (typeof body.studentName === "string") patch.studentName = body.studentName.trim();
  if (typeof body.className === "string") patch.className = body.className.trim();
  if (typeof body.teacherNotes === "string") patch.teacherNotes = body.teacherNotes;
  if (Array.isArray(body.fillMatrix)) patch.fillMatrix = body.fillMatrix as number[][];

  const answers = patch.answers ?? current.answers;
  if (key) {
    const result = scoreSheet(answers, key.answers);
    patch.correctCount = result.correct;
    patch.wrongCount = result.wrong;
    patch.unansweredCount = result.unanswered;
    patch.ambiguousCount = result.ambiguous;
    patch.score = result.score;
    patch.scorePercent = result.scorePercent;
  }
  if (body.status === "verified" || body.status === "draft" || body.status === "synced") {
    patch.status = body.status;
    if (body.status === "verified") patch.verifiedAt = new Date();
  }

  const [updated] = await db
    .update(scans)
    .set(patch)
    .where(eq(scans.id, id))
    .returning();
  return NextResponse.json({ scan: updated });
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  await db.delete(scans).where(eq(scans.id, id));
  return NextResponse.json({ ok: true, id });
}
