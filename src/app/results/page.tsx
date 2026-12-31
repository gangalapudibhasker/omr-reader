import Link from "next/link";
import { ResultsBoard } from "@/components/ResultsBoard";
import { Badge, PageHeader } from "@/components/ui";
import { getStats } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function ResultsPage() {
  const stats = await getStats();
  const rankById = new Map(stats.ranked.map((r) => [r.id, r]));

  return (
    <div>
      <PageHeader
        eyebrow="Screen 5 · Class results"
        title="Results, rankings, analytics & export"
        subtitle="Every verified sheet is ranked automatically (ties share a rank — 1,1,2,3). The podium gets 🥇 1st / 🥈 2nd / 🥉 3rd Award, and the same ranked rows go to CSV, PDF, Google Sheets and WhatsApp. The offline → cloud sync queue lives at the bottom of the right rail."
        right={
          <>
            <Badge tone="accent">{stats.rows.length} sheets</Badge>
            {stats.drafts > 0 && <Badge tone="warn">{stats.drafts} awaiting verification</Badge>}
            {stats.leaderboard[0] && (
              <Badge tone="good">
                🥇 {stats.leaderboard[0].rollNumber} · {stats.leaderboard[0].scorePercent}%
              </Badge>
            )}
            <Link
              href="/scan"
              className="rounded-lg bg-accent px-3 py-1.5 text-[12px] font-semibold text-ink transition hover:bg-accent-2"
            >
              + Scan sheet
            </Link>
          </>
        }
      />
      <ResultsBoard
        scans={stats.rows.map((r) => ({
          id: r.id,
          rollNumber: r.rollNumber,
          studentName: r.studentName,
          className: r.className,
          answers: r.answers,
          status: r.status,
          captureMode: r.captureMode,
          correctCount: r.correctCount,
          wrongCount: r.wrongCount,
          unansweredCount: r.unansweredCount,
          ambiguousCount: r.ambiguousCount,
          score: r.score,
          scorePercent: r.scorePercent,
          avgConfidence: r.avgConfidence,
          processingMs: r.processingMs,
          capturedAt: r.capturedAt.toISOString(),
          deviceInfo: r.deviceInfo,
          rank: rankById.get(r.id)?.rank ?? 0,
          award: rankById.get(r.id)?.award ?? "",
          grade: rankById.get(r.id)?.grade ?? "",
        }))}
        leaderboard={stats.leaderboard.map((r) => ({
          rank: r.rank,
          award: r.award,
          rollNumber: r.rollNumber,
          studentName: r.studentName,
          className: r.className,
          scorePercent: r.scorePercent,
          score: r.score,
          grade: r.grade,
          id: r.id,
        }))}
        answerKey={
          stats.key
            ? {
                answers: stats.key.answers,
                name: stats.key.name,
                examTitle: stats.key.examTitle,
                sheetCode: stats.key.sheetCode,
              }
            : null
        }
        classes={stats.classes}
      />
    </div>
  );
}
