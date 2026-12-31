import { SheetTemplate } from "@/components/SheetTemplate";
import { Badge, PageHeader } from "@/components/ui";
import { getLayout, LAYOUTS } from "@/lib/omr/layouts";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function SheetPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const layoutId = typeof sp.layout === "string" ? sp.layout : "apme";
  const layout = getLayout(layoutId);

  return (
    <div>
      <PageHeader
        eyebrow="Print asset"
        title={`OMR sheet template — ${layout.name}`}
        subtitle={`${layout.sheetCode} · A4 portrait · ${layout.totalQuestions} MCQ × ${layout.options} options · ${layout.columns} columns × ${layout.rowsPerColumn} rows · four solid registration marks${layout.roll ? " · 3-digit roll-number bubble grid (top right)" : ""}. Print at 100% scale (no fit-to-page) on plain white paper.`}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex overflow-hidden rounded-lg border border-line">
              {Object.values(LAYOUTS).map((l) => (
                <Link
                  key={l.id}
                  href={`/sheet?layout=${l.id}`}
                  className={`hud px-2.5 py-1.5 text-[11px] transition ${
                    layout.id === l.id
                      ? "bg-accent/15 text-accent"
                      : "bg-panel text-mist hover:text-chalk"
                  }`}
                >
                  {l.id === "apme" ? "APME 4×25 + roll" : "Classic 2×50"}
                </Link>
              ))}
            </div>
            <Badge tone="accent">{layout.sheetCode}</Badge>
            <Link
              href={`/scan?layout=${layout.id}`}
              className="rounded-lg bg-accent px-3 py-1.5 text-[12px] font-semibold text-ink transition hover:bg-accent-2"
            >
              Open scanner →
            </Link>
          </div>
        }
      />
      <SheetTemplate layoutId={layout.id} />
    </div>
  );
}
