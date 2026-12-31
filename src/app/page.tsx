import Link from "next/link";
import { Badge, Bar, Card, Metric, PageHeader } from "@/components/ui";
import { DashboardActions } from "@/components/DashboardActions";
import { getStats } from "@/lib/queries";
import { gradeFromPercent } from "@/lib/scoring";
import { TOTAL_QUESTIONS } from "@/lib/omr/layout";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const s = await getStats();
  const keySet = s.key ? s.key.answers.split("").filter((c) => c !== "-").length : 0;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Screen 1 · Dashboard"
        title="OMR Scan Pro — Grade 10 Mathematics"
        subtitle="On-device optical mark recognition for a 100-question, 4-option answer sheet. Capture, deskew, read 400 bubbles, verify, score and export — offline first, cloud synced when a network appears."
        right={<DashboardActions />}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Metric label="sheets scanned" value={s.total} sub={`${s.verified} verified · ${s.drafts} draft`} tone="accent" />
        <Metric label="class mean" value={`${s.avg}%`} sub={`top ${s.high}% · lowest ${s.low}%`} tone="good" />
        <Metric
          label="read confidence"
          value={`${Math.round(s.avgConfidence * 100)}%`}
          sub="mean bubble decision margin"
        />
        <Metric label="pipeline speed" value={`${s.avgProcessing} ms`} sub="per sheet, on device" tone="warn" />
        <Metric
          label="master key"
          value={`${keySet}/${TOTAL_QUESTIONS}`}
          sub={s.key ? s.key.sheetCode : "no key configured"}
          tone={keySet === TOTAL_QUESTIONS ? "good" : "bad"}
        />
      </div>

      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            href: "/scan",
            title: "Scan a sheet",
            body: "Live corner detection, alignment guide, flash toggle, auto-capture on lock.",
            cta: "Screen 2",
            icon: "camera",
          },
          {
            href: "/sheet",
            title: "Sheet template",
            body: "Print the A4 OMR sheet with 4 registration marks and the 2 × 50 bubble grid.",
            cta: "Asset",
            icon: "sheet",
          },
          {
            href: "/answer-key",
            title: "Answer key setup",
            body: "Tap-through 100 questions, bulk patterns, paste import, marking scheme.",
            cta: "Screen 4",
            icon: "key",
          },
          {
            href: "/results",
            title: "Results & export",
            body: "Class analytics, CSV/PDF export, WhatsApp share and the offline sync queue.",
            cta: "Screen 5",
            icon: "chart",
          },
        ].map((c) => (
          <Link
            key={c.href}
            href={c.href}
            className="card group p-4 transition hover:border-accent/40 hover:bg-white/[0.05]"
          >
            <div className="flex items-center justify-between">
              <span className="hud text-[10px] uppercase tracking-[0.16em] text-accent">
                {c.cta}
              </span>
              <span className="grid h-7 w-7 place-items-center rounded-lg border border-line bg-ink text-mist transition group-hover:border-accent/40 group-hover:text-accent">
                <Icon name={c.icon} />
              </span>
            </div>
            <h3 className="mt-2 text-[14px] font-semibold text-chalk">{c.title}</h3>
            <p className="mt-1 text-[12px] leading-relaxed text-mist">{c.body}</p>
          </Link>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card
          title="Recent sheets"
          hint="newest first · tap a row to open the verification screen"
          right={
            <Link href="/results" className="hud text-[10.5px] text-accent hover:underline">
              all results →
            </Link>
          }
        >
          <div className="-mx-1 overflow-x-auto">
            <table className="w-full min-w-[620px] text-left text-[12.5px]">
              <thead className="hud border-b border-line text-[10px] uppercase tracking-wider text-mist">
                <tr>
                  <th className="px-2 py-2">roll</th>
                  <th className="px-2 py-2">student</th>
                  <th className="px-2 py-2">class</th>
                  <th className="px-2 py-2 text-right">correct</th>
                  <th className="px-2 py-2 w-36">%</th>
                  <th className="px-2 py-2">grade</th>
                  <th className="px-2 py-2">status</th>
                  <th className="px-2 py-2 text-right">ms</th>
                </tr>
              </thead>
              <tbody>
                {s.recent.map((r) => {
                  const g = gradeFromPercent(r.scorePercent);
                  return (
                    <tr key={r.id} className="border-b border-line/50 last:border-0">
                      <td className="px-2 py-2">
                        <Link
                          href={`/verify/${r.id}`}
                          className="hud text-accent hover:underline"
                        >
                          {r.rollNumber}
                        </Link>
                      </td>
                      <td className="px-2 py-2 text-chalk/85">{r.studentName || "—"}</td>
                      <td className="hud px-2 py-2 text-mist">{r.className}</td>
                      <td className="hud px-2 py-2 text-right text-chalk">
                        {r.correctCount}
                        <span className="text-mist/60">/100</span>
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex items-center gap-2">
                          <Bar
                            value={r.scorePercent}
                            tone={r.scorePercent >= 70 ? "good" : r.scorePercent >= 33 ? "warn" : "bad"}
                          />
                          <span className="hud w-9 text-right text-[11px] text-mist">
                            {r.scorePercent}
                          </span>
                        </div>
                      </td>
                      <td className="hud px-2 py-2 text-mist">{g.grade}</td>
                      <td className="px-2 py-2">
                        <Badge tone={r.status === "draft" ? "warn" : r.status === "synced" ? "accent" : "good"}>
                          {r.status}
                        </Badge>
                      </td>
                      <td className="hud px-2 py-2 text-right text-mist">{r.processingMs}</td>
                    </tr>
                  );
                })}
                {!s.recent.length && (
                  <tr>
                    <td colSpan={8} className="px-2 py-8 text-center text-mist">
                      No sheets yet —{" "}
                      <Link href="/scan" className="text-accent underline">
                        scan the first one
                      </Link>{" "}
                      or generate a demo class above.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="space-y-4">
          <Card title="Score distribution" hint="verified sheets only">
            <ul className="space-y-2">
              {s.bands.map((b) => (
                <li key={b.label} className="flex items-center gap-2 text-[12px]">
                  <span className="hud w-28 shrink-0 text-mist">{b.label}</span>
                  <span className="flex-1">
                    <Bar
                      value={s.scored.length ? (b.count / s.scored.length) * 100 : 0}
                      tone={b.tone}
                    />
                  </span>
                  <span className="hud w-6 text-right text-chalk">{b.count}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3">
              <MiniStat label="easy Qs" value={s.topicMix.easy} tone="good" />
              <MiniStat label="medium" value={s.topicMix.medium} tone="warn" />
              <MiniStat label="hard Qs" value={s.topicMix.hard} tone="bad" />
            </div>
          </Card>

          <Card title="Class / section" hint="sheets · mean score · pending">
            <ul className="space-y-2">
              {s.perClass.map((c) => (
                <li key={c.className} className="flex items-center gap-3 text-[12.5px]">
                  <span className="hud w-14 text-chalk">{c.className}</span>
                  <span className="flex-1">
                    <Bar value={c.mean} tone={c.mean >= 70 ? "good" : c.mean >= 33 ? "warn" : "bad"} />
                  </span>
                  <span className="hud w-12 text-right text-mist">{c.mean}%</span>
                  <span className="hud w-20 text-right text-mist/70">
                    {c.sheets} sheet{c.sheets === 1 ? "" : "s"}
                  </span>
                  {c.drafts > 0 && <Badge tone="warn">{c.drafts} draft</Badge>}
                </li>
              ))}
              {!s.perClass.length && <li className="text-[12.5px] text-mist">No data yet.</li>}
            </ul>
          </Card>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card
          title="Hardest questions"
          hint="lowest accuracy across all verified sheets"
          right={
            <Link href="/results" className="hud text-[10.5px] text-accent hover:underline">
              full analysis →
            </Link>
          }
        >
          <ul className="space-y-1.5">
            {s.hardest.map((q) => (
              <li key={q.q} className="flex items-center gap-3 text-[12px]">
                <span className="hud w-12 text-mist">Q{q.q}</span>
                <span className="hud w-12 text-chalk">key {q.key}</span>
                <span className="flex-1">
                  <Bar value={q.accuracy} tone={q.accuracy >= 40 ? "warn" : "bad"} />
                </span>
                <span className="hud w-14 text-right text-mist">{q.accuracy}%</span>
                <span className="hud w-16 text-right text-mist/70">
                  {q.correct}/{q.attempted}
                </span>
              </li>
            ))}
            {!s.hardest.length && <li className="text-[12px] text-mist">No verified sheets yet.</li>}
          </ul>
        </Card>

        <Card
          title="Pipeline health"
          hint="what the phone does per sheet, in order"
          right={
            <Link href="/docs" className="hud text-[10.5px] text-accent hover:underline">
              architecture & Flutter source →
            </Link>
          }
        >
          <ol className="space-y-2">
            {[
              ["camera stream", "1080p · rear sensor · 30 fps preview"],
              ["downscale + grayscale", "300 px analysis buffer, BT.601 luma"],
              ["otsu threshold", "global ink level, recomputed per frame"],
              ["connected components", "square-ish, solid, correctly sized blobs"],
              ["4-mark lock + stability", "quality ≥ 0.7 for 850 ms → auto capture"],
              ["homography warp", "full-res crop → A4 rectified 900×1273"],
              ["400 ROI fill ratio", "inner 82% of each bubble circle"],
              ["adaptive classify", "median / p92 based threshold → A·B·C·D·blank·double"],
            ].map(([step, detail], i) => (
              <li key={step} className="flex items-start gap-2.5">
                <span className="hud mt-0.5 w-5 shrink-0 text-accent/80">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="min-w-0">
                  <span className="block text-[12.5px] text-chalk">{step}</span>
                  <span className="hud block text-[10.5px] text-mist/80">{detail}</span>
                </span>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}

function MiniStat({ label, value, tone }: { label: string; value: number; tone: string }) {
  const tones: Record<string, string> = {
    good: "text-good",
    warn: "text-warn",
    bad: "text-bad",
  };
  return (
    <div className="rounded-lg border border-line bg-panel px-2.5 py-2">
      <div className="hud text-[9.5px] uppercase tracking-wider text-mist">{label}</div>
      <div className={`mt-0.5 text-lg font-semibold ${tones[tone]}`}>{value}</div>
    </div>
  );
}

function Icon({ name }: { name: string }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.7 } as const;
  if (name === "camera")
    return (
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" {...common}>
        <path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h1.7l1-1.6h5.6l1 1.6h1.7A2.5 2.5 0 0 1 21 8.5v8A2.5 2.5 0 0 1 18.5 19h-13A2.5 2.5 0 0 1 3 16.5v-8Z" />
        <circle cx="12" cy="12.5" r="3.4" />
      </svg>
    );
  if (name === "sheet")
    return (
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" {...common}>
        <rect x="5" y="3" width="14" height="18" rx="2" />
        <circle cx="9.5" cy="8" r="1.2" />
        <circle cx="14.5" cy="8" r="1.2" />
        <circle cx="9.5" cy="13" r="1.2" fill="currentColor" />
        <circle cx="14.5" cy="13" r="1.2" />
      </svg>
    );
  if (name === "key")
    return (
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" {...common}>
        <circle cx="8" cy="12" r="4" />
        <path d="M12 12h9M18 12v3M21 12v2.5" />
      </svg>
    );
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" {...common}>
      <path d="M4 20V6M4 20h16" />
      <path d="M8 20v-6M12.5 20V9M17 20v-9" />
    </svg>
  );
}
