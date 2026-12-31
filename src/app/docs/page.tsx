import Link from "next/link";
import { CodeBlock } from "@/components/CodeBlock";
import { Badge, Card, PageHeader } from "@/components/ui";
import { SNIPPETS } from "@/lib/docs/snippets";

export const dynamic = "force-dynamic";

const LAYERS = [
  {
    name: "Presentation",
    tone: "accent",
    items: [
      "Flutter 3.27 · Material 3 · go_router",
      "Riverpod state (scan / key / results providers)",
      "5 screens + CustomPainter overlay",
    ],
  },
  {
    name: "Capture",
    tone: "warn",
    items: [
      "camera ^0.11 · rear sensor · 1080p",
      "startImageStream → YUV420 luma plane",
      "torch via setFlashMode · orientation lock",
    ],
  },
  {
    name: "Engine (on-device)",
    tone: "good",
    items: [
      "opencv_dart FFI in Isolate.run",
      "Otsu → connectedComponents → 4-mark lock",
      "getPerspectiveTransform → warpPerspective",
      "400 circular ROIs → adaptive fill threshold",
    ],
  },
  {
    name: "Data",
    tone: "mist",
    items: [
      "drift/SQLite: answer_keys · scans · sync_queue",
      "Hive box for deviceId + last sync cursor",
      "local JPEG of every rectified sheet",
    ],
  },
  {
    name: "Sync & Export",
    tone: "accent",
    items: [
      "connectivity_plus stream + WorkManager 15 min",
      "Dio POST /api/sync (idempotent upsert by uuid)",
      "csv + pdf + share_plus (WhatsApp/Mail/Drive)",
    ],
  },
];

const SCREEN_FLOW = [
  { n: "1", name: "Dashboard", detail: "totals · mean · pending sync", href: "/" },
  { n: "2", name: "Camera scanner", detail: "overlay · auto-capture · torch", href: "/scan" },
  { n: "3", name: "Verification", detail: "100 cells · manual override", href: null },
  { n: "4", name: "Answer key setup", detail: "tap A–D · bulk · paste import", href: "/answer-key" },
  { n: "5", name: "Results & export", detail: "analytics · CSV/PDF · share", href: "/results" },
];

export default function DocsPage() {
  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Deliverables 1–4"
        title="Mobile app architecture & Flutter source"
        subtitle="This web build is a browser demo of the screens and pipeline. The Android app you install on the phone is in mobile/."
        right={
          <>
            <Badge tone="accent">Flutter 3.27 · Dart 3.5</Badge>
            <Badge tone="good">OpenCV 4.x on device</Badge>
            <Link
              href="/scan"
              className="rounded-lg bg-accent px-3 py-1.5 text-[12px] font-semibold text-ink transition hover:bg-accent-2"
            >
              Try the live pipeline
            </Link>
          </>
        }
      />

      <Card
        title="1 · Layered architecture"
        hint="nothing below the Sync layer needs a network; the engine never leaves the phone"
      >
        <div className="grid gap-2 lg:grid-cols-5">
          {LAYERS.map((l, i) => (
            <div key={l.name} className="relative">
              <div className="card h-full p-3">
                <div className="flex items-center gap-2">
                  <span className="hud text-[10px] text-mist/60">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <h3 className="text-[12.5px] font-semibold text-chalk">{l.name}</h3>
                </div>
                <ul className="mt-2 space-y-1">
                  {l.items.map((it) => (
                    <li key={it} className="flex items-start gap-1.5 text-[11.5px] text-mist">
                      <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-accent/70" />
                      <span>{it}</span>
                    </li>
                  ))}
                </ul>
              </div>
              {i < LAYERS.length - 1 && (
                <span className="hud pointer-events-none absolute -right-2 top-1/2 hidden -translate-y-1/2 text-accent/50 lg:block">
                  →
                </span>
              )}
            </div>
          ))}
        </div>

        <div className="mt-3 grid gap-2 rounded-xl border border-line bg-ink p-3 text-[11.5px] text-mist sm:grid-cols-3">
          <div>
            <span className="hud text-[10px] uppercase tracking-wider text-accent">
              offline path
            </span>
            <p className="mt-1">
              capture → engine → SQLite row → verification → local score. Zero network,
              zero cloud, ~300 ms per sheet.
            </p>
          </div>
          <div>
            <span className="hud text-[10px] uppercase tracking-wider text-accent">
              online path
            </span>
            <p className="mt-1">
              connectivity_plus fires → outbox drained → POST /api/sync → Postgres upsert →
              rows marked <span className="hud text-chalk">synced</span>.
            </p>
          </div>
          <div>
            <span className="hud text-[10px] uppercase tracking-wider text-accent">
              failure path
            </span>
            <p className="mt-1">
              timeout → attempt counter +1, exponential backoff, WorkManager retries every
              15 min. Records are idempotent by device UUID.
            </p>
          </div>
        </div>
      </Card>

      <Card title="2 · Screen flow" hint="tap a node to open the live equivalent in this build">
        <div className="flex flex-wrap items-stretch gap-2">
          {SCREEN_FLOW.map((s, i) => (
            <div key={s.n} className="flex min-w-[170px] flex-1 items-center gap-2">
              {s.href ? (
                <Link
                  href={s.href}
                  className="card flex-1 p-3 transition hover:border-accent/45 hover:bg-white/[0.05]"
                >
                  <NodeBody s={s} />
                </Link>
              ) : (
                <div className="card flex-1 p-3">
                  <NodeBody s={s} />
                </div>
              )}
              {i < SCREEN_FLOW.length - 1 && (
                <span className="hud text-accent/50">→</span>
              )}
            </div>
          ))}
        </div>
        <div className="mt-3 space-y-1 text-[11.5px] text-mist">
          <p>
            <span className="hud text-chalk">2 → 3:</span> auto-capture fires only when the
            quad is locked, ≥14% of the frame and stable for 850 ms; otherwise the teacher
            taps the shutter.
          </p>
          <p>
            <span className="hud text-chalk">3 → 5:</span> verifying writes the score with
            the active key and flips status <span className="hud">draft → verified</span>;
            the results screen then re-renders analytics from the local DB stream.
          </p>
          <p>
            <span className="hud text-chalk">4 → 3:</span> changing the key re-scores every
            stored sheet locally (no re-scan needed) and queues an{" "}
            <span className="hud">upsert_key</span> op.
          </p>
        </div>
      </Card>

      <Card title="Android app" hint="source in mobile/ (copy of github.com/gangalapudibhasker/omr-reader, with fixes)">
        <p className="text-[12.5px] text-mist">
          APK download and Telugu install steps are on the{" "}
          <Link href="/guide" className="text-accent underline">mobile guide</Link> page. The Dart
          listings further down this page are design sketches that have not been compiled; the
          working code is in <span className="hud">mobile/</span>.
        </p>
      </Card>

      <Card
        title="Google Sheets sync + automatic rankings"
        hint="data lands in a real spreadsheet; ranks and awards are computed on every save"
      >
        <div className="grid gap-3 text-[12.5px] text-mist sm:grid-cols-2">
          <div>
            <span className="hud text-[10px] uppercase tracking-wider text-accent">
              google sheets (server side)
            </span>
            <ol className="mt-1.5 list-decimal space-y-1 pl-4">
              <li>console.cloud.google.com → service account → enable <b>Google Sheets API</b> → create JSON key</li>
              <li>create a spreadsheet, share it (Editor) with the service-account email</li>
              <li>set <span className="hud text-chalk">GOOGLE_SHEETS_SPREADSHEET_ID</span>,{" "}
                <span className="hud text-chalk">GOOGLE_SERVICE_ACCOUNT_EMAIL</span>,{" "}
                <span className="hud text-chalk">GOOGLE_PRIVATE_KEY</span> in <span className="hud">.env</span> (placeholders are already there)</li>
              <li>press <b>☁ Sync to Google Sheets</b> on /results — rows are <b>upserted by Roll No</b> into tab <span className="hud">Results</span> (never duplicated), podium rewritten into tab <span className="hud">Awards</span></li>
            </ol>
          </div>
          <div>
            <span className="hud text-[10px] uppercase tracking-wider text-accent">
              ranking &amp; awards (works fully offline)
            </span>
            <ul className="mt-1.5 space-y-1">
              <li>· every verified sheet gets a <b>dense rank</b> — ties share a rank (95, 88, 88, 60 → <span className="hud">1, 2, 2, 3</span>)</li>
              <li>· rank 1/2/3 → <b>🥇 1st Award · 🥈 2nd Award · 🥉 3rd Award</b></li>
              <li>· shown on /results leaderboard, the rank column of the table, the verify page badge, CSV, PDF and the Sheets <span className="hud">Awards</span> tab</li>
              <li>· API: <span className="hud text-accent">GET /api/leaderboard?top=10&class=10-A</span></li>
              <li>· Flutter: the Android app computes the same ranking on the phone</li>
            </ul>
          </div>
        </div>
      </Card>

      <Card
        title="4 · Engine self-test (measured, not estimated)"
        hint="scripts/omr-selftest.cjs — rasterises the real sheet geometry, drops it on a noisy desk with random perspective, then runs detect → warp → read"
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ["499 / 500", "answers correct", "99.8% across 5 randomised sheets (blanks, faint marks and double marks included)"],
            ["99.35%", "bubble-level accuracy", "1 974 of 2 000 individual bubble decisions"],
            ["1.2 – 2.6 px", "corner localisation error", "on a 1 000 px frame — sub-pixel relative to the 27 px mark"],
            ["0 / 5", "detection failures", "with perspective jitter up to 9% and heavy sensor noise"],
          ].map(([v, k, d]) => (
            <div key={k} className="rounded-xl border border-line bg-ink p-3">
              <div className="text-[20px] font-semibold leading-none text-good">{v}</div>
              <div className="hud mt-1.5 text-[10px] uppercase tracking-wider text-mist">{k}</div>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-mist/85">{d}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 grid gap-2 text-[11.5px] text-mist sm:grid-cols-2">
          <div className="rounded-lg border border-line bg-ink p-3">
            <span className="hud text-[10px] uppercase tracking-wider text-accent">
              reproduce
            </span>
            <pre className="hud mt-1.5 overflow-x-auto text-[11px] text-chalk/85">
{`npx tsc src/lib/omr/*.ts src/lib/scoring.ts \\
  --outDir /tmp/omr --module commonjs \\
  --target es2022 --lib es2022,dom --skipLibCheck
node scripts/omr-selftest.cjs`}
            </pre>
          </div>
          <div className="rounded-lg border border-line bg-ink p-3">
            <span className="hud text-[10px] uppercase tracking-wider text-accent">
              two bugs this caught
            </span>
            <ul className="mt-1.5 space-y-1 text-[11.5px]">
              <li>
                · a plain Otsu split classifies a mid-grey desk as ink, so the marks merged
                into one huge blob → replaced with a local adaptive threshold restricted to
                a dilated paper mask.
              </li>
              <li>
                · warping the mark quad onto the output <em>rectangle</em> instead of the mark
                <em> grid</em> shifted all 400 ROIs by ~12% → answer accuracy was 3.6% before
                the fix, 99.8% after.
              </li>
            </ul>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,290px)]">
        <div className="space-y-4">
          {SNIPPETS.map((s) => (
            <section key={s.id} id={s.id} className="scroll-mt-24">
              <div className="mb-2 flex flex-wrap items-baseline gap-2">
                <h2 className="text-[15px] font-semibold text-chalk">{s.title}</h2>
                <span className="hud text-[10.5px] text-mist">{s.file}</span>
              </div>
              <p className="mb-2 max-w-3xl text-[12.5px] leading-relaxed text-mist">
                {s.summary}
              </p>
              <CodeBlock code={s.code} lang={s.lang} filename={s.file} />
            </section>
          ))}
        </div>

        <aside className="space-y-4">
          <div className="card sticky top-24 p-4">
            <h3 className="text-[13px] font-semibold text-chalk">On this page</h3>
            <ul className="mt-2 space-y-1">
              {SNIPPETS.map((s) => (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    className="hud block truncate rounded-md px-2 py-1 text-[11px] text-mist transition hover:bg-white/5 hover:text-accent"
                  >
                    {s.title}
                  </a>
                </li>
              ))}
            </ul>
            <div className="mt-3 border-t border-line pt-3">
              <h4 className="hud text-[10px] uppercase tracking-wider text-mist">
                robustness rules
              </h4>
              <ul className="mt-2 space-y-1 text-[11.5px] text-mist">
                <li>· Otsu per frame — no hard-coded ink level</li>
                <li>· fill threshold from median/p92 of all 400 bubbles</li>
                <li>· double mark = wrong, never guessed</li>
                <li>· confidence &lt; 0.7 flags the cell for review</li>
                <li>· ML Kit document scanner as fallback quad source</li>
                <li>· pure-Dart <span className="hud">image</span> path if OpenCV ABI missing</li>
              </ul>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

function NodeBody({ s }: { s: { n: string; name: string; detail: string } }) {
  return (
    <>
      <div className="flex items-center gap-2">
        <span className="grid h-5 w-5 place-items-center rounded-md border border-accent/40 bg-accent/10 text-[10px] font-semibold text-accent">
          {s.n}
        </span>
        <span className="text-[12.5px] font-semibold text-chalk">{s.name}</span>
      </div>
      <p className="hud mt-1.5 text-[10.5px] text-mist">{s.detail}</p>
    </>
  );
}
