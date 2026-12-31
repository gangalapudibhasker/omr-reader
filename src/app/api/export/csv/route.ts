import { db } from "@/db";
import { scans } from "@/db/schema";
import { desc } from "drizzle-orm";
import { getActiveKey } from "@/lib/seed";
import { awardFor, gradeFromPercent, questionAnalysis, rankRows } from "@/lib/scoring";

export const dynamic = "force-dynamic";

function csvCell(v: unknown) {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(rows: unknown[][]) {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}

/**
 * GET /api/export/csv?mode=summary|detailed|analysis
 * The Flutter app generates exactly this payload on-device with the `csv`
 * package and hands it to `share_plus` (WhatsApp / Mail / Drive).
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("mode") ?? "summary";
  const cls = searchParams.get("class");
  const key = await getActiveKey();
  let rows = await db.select().from(scans).orderBy(scans.className, scans.rollNumber);
  if (cls && cls !== "all") rows = rows.filter((r) => r.className === cls);

  const stamp = new Date().toISOString().slice(0, 10);
  const ranked = rankRows(rows);
  const rankById = new Map(ranked.map((r) => [r.id, r]));
  let body: string;
  let filename: string;

  if (mode === "detailed") {
    const header = [
      "Roll No",
      "Student Name",
      "Class",
      "Status",
      ...Array.from({ length: 100 }, (_, i) => `Q${i + 1}`),
      "Correct",
      "Wrong",
      "Unanswered",
      "Score",
      "Score %",
    ];
    const data = rows.map((r) => [
      r.rollNumber,
      r.studentName,
      r.className,
      r.status,
      ...Array.from({ length: 100 }, (_, i) => r.answers[i] ?? "-"),
      r.correctCount,
      r.wrongCount,
      r.unansweredCount,
      r.score,
      r.scorePercent,
    ]);
    body = toCsv([
      [`OMR Detailed Response Sheet — ${key?.examTitle ?? "Exam"}`],
      [`Exported`, new Date().toISOString()],
      [],
      header,
      ...data,
    ]);
    filename = `omr-detailed-responses-${stamp}.csv`;
  } else if (mode === "analysis") {
    const analysis = key ? questionAnalysis(rows.map((r) => r.answers), key.answers) : [];
    body = toCsv([
      [`Question-wise analysis — ${key?.examTitle ?? "Exam"}`],
      [`Students analysed`, rows.length],
      [],
      [
        "Question",
        "Key",
        "Attempted",
        "Correct",
        "Accuracy %",
        "A",
        "B",
        "C",
        "D",
        "Blank",
        "Double-mark",
        "Difficulty",
      ],
      ...analysis.map((a) => [
        a.q,
        a.key,
        a.attempted,
        a.correct,
        a.accuracy,
        ...a.distribution,
        a.blank,
        a.multiple,
        a.difficulty,
      ]),
    ]);
    filename = `omr-question-analysis-${stamp}.csv`;
  } else {
    body = toCsv([
      [`Class Result — ${key?.examTitle ?? "Exam"}`],
      [`Sheet code`, key?.sheetCode ?? ""],
      [`Marking`, `+${key?.correctMark ?? 1} / -${key?.negativeMark ?? 0}`],
      [`Exported`, new Date().toISOString()],
      [],
      [
        "Rank",
        "Award",
        "Roll No",
        "Student Name",
        "Class",
        "Correct",
        "Wrong",
        "Unanswered",
        "Double marks",
        "Score",
        "Max",
        "Score %",
        "Grade",
        "Remark",
        "Status",
        "Captured At",
        "Capture Mode",
        "Device",
      ],
      ...ranked.map((r) => {
        const g = gradeFromPercent(r.scorePercent);
        return [
          `#${r.rank}`,
          awardFor(r.rank),
          r.rollNumber,
          r.studentName,
          r.className,
          r.correctCount,
          r.wrongCount,
          r.unansweredCount,
          r.ambiguousCount,
          r.score,
          100 * (key?.correctMark ?? 1),
          r.scorePercent,
          g.grade,
          g.remark,
          r.status,
          r.capturedAt.toISOString(),
          r.captureMode,
          r.deviceInfo ?? "",
        ];
      }),
    ]);
    filename = `omr-class-results-${stamp}.csv`;
  }

  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
