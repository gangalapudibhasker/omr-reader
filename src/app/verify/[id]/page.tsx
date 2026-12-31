import Link from "next/link";
import { notFound } from "next/navigation";
import { VerificationBoard } from "@/components/VerificationBoard";
import { Badge, PageHeader } from "@/components/ui";
import { getScanWithKey } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function VerifyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { scan, key, neighbours, rankInfo } = await getScanWithKey(id);
  if (!scan) notFound();

  return (
    <div>
      <PageHeader
        eyebrow="Screen 3 · Verification"
        title="Confirm the extracted sheet"
        subtitle="Every bubble the camera read, with its measured fill ratio. Tap any option to override it — scoring updates live before you lock the sheet."
        right={
          <>
            <Badge tone="accent">sheet {scan.sheetCode}</Badge>
            <Link
              href="/results"
              className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-mist transition hover:text-chalk"
            >
              All results
            </Link>
          </>
        }
      />
      <VerificationBoard
        scan={{
          id: scan.id,
          rollNumber: scan.rollNumber,
          studentName: scan.studentName,
          className: scan.className,
          answers: scan.answers,
          fillMatrix: scan.fillMatrix,
          status: scan.status,
          captureMode: scan.captureMode,
          avgConfidence: scan.avgConfidence,
          detectionQuality: scan.detectionQuality,
          processingMs: scan.processingMs,
          deviceInfo: scan.deviceInfo,
          capturedAt: scan.capturedAt.toISOString(),
          teacherNotes: scan.teacherNotes,
          score: scan.score,
          scorePercent: scan.scorePercent,
          correctCount: scan.correctCount,
          wrongCount: scan.wrongCount,
          unansweredCount: scan.unansweredCount,
          ambiguousCount: scan.ambiguousCount,
        }}
        answerKey={
          key
            ? { answers: key.answers, name: key.name, examTitle: key.examTitle }
            : null
        }
        neighbours={neighbours}
        rankInfo={rankInfo}
      />
    </div>
  );
}
