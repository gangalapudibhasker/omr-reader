import { NextResponse } from "next/server";
import { db } from "@/db";
import { scans } from "@/db/schema";
import { desc } from "drizzle-orm";
import { TOTAL_QUESTIONS } from "@/lib/omr/layout";
import { getActiveKey } from "@/lib/seed";
import { scoreSheet } from "@/lib/scoring";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const cls = searchParams.get("class");
  const status = searchParams.get("status");
  const q = searchParams.get("q");

  const rows = await db.select().from(scans).orderBy(desc(scans.capturedAt));
  const filtered = rows.filter((r) => {
    if (cls && r.className !== cls) return false;
    if (status && r.status !== status) return false;
    if (q) {
      const needle = q.toLowerCase();
      return (
        r.rollNumber.toLowerCase().includes(needle) ||
        r.studentName.toLowerCase().includes(needle)
      );
    }
    return true;
  });
  return NextResponse.json({ scans: filtered, count: filtered.length });
}

/** POST = save a freshly scanned sheet (Screen 2 -> Screen 3 handoff) */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const key = await getActiveKey();

  const answers = String(body.answers ?? "")
    .toUpperCase()
    .replace(/[^ABCD*]/g, "-")
    .padEnd(TOTAL_QUESTIONS, "-")
    .slice(0, TOTAL_QUESTIONS);

  const result = key ? scoreSheet(answers, key.answers) : null;
  const fillMatrix = Array.isArray(body.fillMatrix)
    ? (body.fillMatrix as number[][]).slice(0, TOTAL_QUESTIONS)
    : null;

  const [created] = await db
    .insert(scans)
    .values({
      rollNumber: String(body.rollNumber ?? "").trim() || `UNASSIGNED-${Date.now() % 10000}`,
      studentName: String(body.studentName ?? "").trim(),
      className: String(body.className ?? "10-A").trim() || "10-A",
      answerKeyId: key?.id ?? null,
      sheetCode: String(body.sheetCode ?? key?.sheetCode ?? "MATH10-OMR-V1"),
      answers,
      fillMatrix,
      correctCount: result?.correct ?? 0,
      wrongCount: result?.wrong ?? 0,
      unansweredCount: result?.unanswered ?? 0,
      ambiguousCount: result?.ambiguous ?? 0,
      score: result?.score ?? 0,
      scorePercent: result?.scorePercent ?? 0,
      avgConfidence: Number(body.avgConfidence ?? 0),
      detectionQuality: Number(body.detectionQuality ?? 0),
      status: body.status === "verified" ? "verified" : "draft",
      captureMode: (["camera", "demo", "upload", "manual"] as const).includes(
        body.captureMode as "camera",
      )
        ? (body.captureMode as "camera")
        : "camera",
      deviceInfo: typeof body.deviceInfo === "string" ? body.deviceInfo : null,
      processingMs: Number(body.processingMs ?? 0),
      verifiedAt: body.status === "verified" ? new Date() : null,
    })
    .returning();

  return NextResponse.json({ scan: created, scored: result }, { status: 201 });
}

/** DELETE = clear every sheet stored in the cloud (teacher reset) */
export async function DELETE() {
  const removed = await db.delete(scans).returning({ id: scans.id });
  return NextResponse.json({ deleted: removed.length });
}
