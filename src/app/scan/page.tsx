import { ScannerApp } from "@/components/scanner/ScannerApp";
import { PageHeader, Badge } from "@/components/ui";
import { getActiveKey } from "@/lib/seed";
import { getLayout, LAYOUTS } from "@/lib/omr/layouts";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function ScanPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const layoutId = typeof sp.layout === "string" ? sp.layout : "apme";
  const layout = getLayout(layoutId);
  const key = await getActiveKey();

  return (
    <div>
      <PageHeader
        eyebrow="Screen 2 · Camera scanner"
        title="Scan an OMR sheet"
        subtitle={`${layout.name} — ${layout.columns}×${layout.rowsPerColumn} grid${layout.roll ? " + 3-digit roll-number bubbles" : ""}. Live registration-mark detection with an alignment guide, auto-capture on lock, then the full on-device pipeline: crop → deskew → bubble ROIs → adaptive classification.`}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex overflow-hidden rounded-lg border border-line">
              {Object.values(LAYOUTS).map((l) => (
                <Link
                  key={l.id}
                  href={`/scan?layout=${l.id}`}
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
            <Badge tone={key ? "good" : "bad"}>
              master key {key ? "loaded" : "missing"}
            </Badge>
            <Badge tone="accent">{layout.sheetCode}</Badge>
            <Link
              href={`/sheet?layout=${layout.id}`}
              className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-mist transition hover:text-chalk"
            >
              Print sheet template
            </Link>
          </div>
        }
      />
      <div lang="te" className="mb-4 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-[13px] text-warn">
        ఈ web scanner demo మాత్రమే. దీని sheet కొలతలు మీ APMF print sheet తో సరిపోవు. అసలు పరీక్షకు{" "}
        <Link href="/guide" className="font-semibold underline">Android app</Link> వాడండి.
      </div>
      <ScannerApp
        keyAnswers={key?.answers ?? null}
        sheetCode={layout.sheetCode}
        examTitle={key?.examTitle ?? "100 MCQ · 4 options"}
        layoutId={layout.id}
      />
    </div>
  );
}
