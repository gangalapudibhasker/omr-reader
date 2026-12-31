import { NextResponse } from "next/server";
import { getStats } from "@/lib/queries";

export const dynamic = "force-dynamic";

/**
 * GET /api/leaderboard — dense ranking over every stored sheet.
 * Ties share a rank (1,1,2,3…). Ranks 1-3 carry the awards.
 * The Flutter app calls this after syncing, and also computes it locally
 * from SQLite so ranking works fully offline.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const cls = searchParams.get("class");
  const top = Math.max(1, Math.min(100, Number(searchParams.get("top") ?? 10)));

  const stats = await getStats();
  let ranked = stats.ranked;
  if (cls && cls !== "all") ranked = ranked.filter((r) => r.className === cls);

  return NextResponse.json({
    total: ranked.length,
    leaderboard: ranked.slice(0, top).map((r) => ({
      rank: r.rank,
      award: r.award,
      id: r.id,
      rollNumber: r.rollNumber,
      studentName: r.studentName,
      className: r.className,
      correctCount: r.correctCount,
      wrongCount: r.wrongCount,
      unansweredCount: r.unansweredCount,
      ambiguousCount: r.ambiguousCount,
      score: r.score,
      scorePercent: r.scorePercent,
      grade: r.grade,
      status: r.status,
      capturedAt: r.capturedAt,
    })),
    podium: ranked.filter((r) => r.rank <= 3).map((r) => ({
      rank: r.rank,
      award: r.award,
      rollNumber: r.rollNumber,
      studentName: r.studentName,
      scorePercent: r.scorePercent,
      grade: r.grade,
    })),
  });
}
