import { NextResponse } from "next/server";
import { db } from "@/db";
import { answerKeys } from "@/db/schema";
import { eq } from "drizzle-orm";
import { SHEET_CODE, TOTAL_QUESTIONS } from "@/lib/omr/layout";
import { getActiveKey, listKeys } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  if (searchParams.get("all") === "1") {
    const keys = await listKeys();
    return NextResponse.json({ keys });
  }
  const key = await getActiveKey();
  return NextResponse.json({ key });
}

function sanitize(answers: string) {
  const up = answers.toUpperCase().replace(/[^ABCD]/g, "-");
  return up.padEnd(TOTAL_QUESTIONS, "-").slice(0, TOTAL_QUESTIONS);
}

/** PUT = update the active key (used by Screen 4: Answer Key Setup) */
export async function PUT(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const key = await getActiveKey();
  if (!key) {
    return NextResponse.json({ error: "no active key" }, { status: 404 });
  }
  const patch: Partial<typeof answerKeys.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (typeof body.answers === "string") patch.answers = sanitize(body.answers);
  if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim();
  if (typeof body.examTitle === "string" && body.examTitle.trim())
    patch.examTitle = body.examTitle.trim();
  if (typeof body.className === "string") patch.gradeLevel = body.className;
  if (typeof body.correctMark === "number") patch.correctMark = body.correctMark;
  if (typeof body.negativeMark === "number") patch.negativeMark = body.negativeMark;

  const [updated] = await db
    .update(answerKeys)
    .set(patch)
    .where(eq(answerKeys.id, key.id))
    .returning();
  return NextResponse.json({ key: updated });
}

/** POST = create a brand new key version and make it active */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const answers = sanitize(
    typeof body.answers === "string" && body.answers.length
      ? body.answers
      : "-".repeat(TOTAL_QUESTIONS),
  );
  const [created] = await db
    .insert(answerKeys)
    .values({
      name:
        typeof body.name === "string" && body.name.trim()
          ? body.name.trim()
          : `Answer Key · ${new Date().toLocaleDateString()}`,
      examTitle:
        typeof body.examTitle === "string" && body.examTitle.trim()
          ? body.examTitle.trim()
          : "100 MCQ · 4 options",
      sheetCode: SHEET_CODE,
      answers,
      correctMark: typeof body.correctMark === "number" ? body.correctMark : 1,
      negativeMark: typeof body.negativeMark === "number" ? body.negativeMark : 0,
      isActive: true,
      createdBy: typeof body.createdBy === "string" ? body.createdBy : "teacher",
    })
    .returning();

  // keep exactly one active key version
  const all = await db.select({ id: answerKeys.id }).from(answerKeys);
  for (const row of all) {
    if (row.id !== created.id) {
      await db
        .update(answerKeys)
        .set({ isActive: false, updatedAt: new Date() })
        .where(eq(answerKeys.id, row.id));
    }
  }
  return NextResponse.json({ key: created });
}
