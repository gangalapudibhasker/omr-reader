import { NextResponse } from "next/server";
import { getStats } from "@/lib/queries";

export const dynamic = "force-dynamic";

/** Dashboard payload — mirrors exactly what the Flutter app computes locally. */
export async function GET() {
  const stats = await getStats();
  return NextResponse.json({
    ...stats,
    rows: undefined,
    scored: undefined,
    analysis: undefined,
    recent: stats.recent.map((r) => ({
      id: r.id,
      rollNumber: r.rollNumber,
      studentName: r.studentName,
      className: r.className,
      scorePercent: r.scorePercent,
      correctCount: r.correctCount,
      status: r.status,
      capturedAt: r.capturedAt,
      captureMode: r.captureMode,
      processingMs: r.processingMs,
      avgConfidence: r.avgConfidence,
    })),
    key: stats.key
      ? {
          id: stats.key.id,
          name: stats.key.name,
          examTitle: stats.key.examTitle,
          sheetCode: stats.key.sheetCode,
          answers: stats.key.answers,
          correctMark: stats.key.correctMark,
          negativeMark: stats.key.negativeMark,
          updatedAt: stats.key.updatedAt,
        }
      : null,
    hardest: stats.hardest,
  });
}
