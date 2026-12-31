import { AnswerKeyEditor } from "@/components/AnswerKeyEditor";
import { Badge, PageHeader } from "@/components/ui";
import { getActiveKey } from "@/lib/seed";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function AnswerKeyPage() {
  const key = await getActiveKey();
  const set = key ? key.answers.split("").filter((c) => c !== "-").length : 0;

  return (
    <div>
      <PageHeader
        eyebrow="Screen 4 · Answer key setup"
        title="Master answer key"
        subtitle="Define the correct option for all 100 questions. The key is written to the device database first (works fully offline) and mirrored to the cloud on sync; scoring happens locally the moment a sheet is verified."
        right={
          <>
            <Badge tone={set === 100 ? "good" : "warn"}>{set}/100 answered</Badge>
            <Badge tone="accent">{key?.sheetCode ?? "MATH10-OMR-V1"}</Badge>
            <Link
              href="/scan"
              className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-mist transition hover:text-chalk"
            >
              Scan a sheet
            </Link>
          </>
        }
      />
      <AnswerKeyEditor
        initial={
          key
            ? {
                id: key.id,
                name: key.name,
                examTitle: key.examTitle,
                answers: key.answers,
                sheetCode: key.sheetCode,
                correctMark: key.correctMark,
                negativeMark: key.negativeMark,
              }
            : null
        }
      />
    </div>
  );
}
