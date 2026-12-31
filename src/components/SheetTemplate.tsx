"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { renderSheet } from "@/lib/omr/renderSheet";
import { makeDemoCapture } from "@/lib/omr/demoCapture";
import { detectSheetCorners } from "@/lib/omr/detect";
import { downscale } from "@/lib/omr/pipeline";
import { cornerMarksPxL, getLayout } from "@/lib/omr/layouts";

export function SheetTemplate({ layoutId = "apme" }: { layoutId?: string }) {
  const layout = getLayout(layoutId);
  const sheetRef = useRef<HTMLCanvasElement | null>(null);
  const camRef = useRef<HTMLCanvasElement | null>(null);
  const [roll, setRoll] = useState("");
  const [name, setName] = useState("");
  const [cls, setCls] = useState("X");
  const [camInfo, setCamInfo] = useState<string | null>(null);

  const drawSheet = useCallback(() => {
    const canvas = sheetRef.current;
    if (!canvas) return;
    canvas.width = layout.sheetW;
    canvas.height = layout.sheetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    renderSheet(ctx, layout.sheetW, {
      rollNumber: roll,
      studentName: name,
      className: cls,
      layout,
    });
  }, [roll, name, cls, layout]);

  useEffect(() => {
    drawSheet();
  }, [drawSheet]);

  const downloadPng = () => {
    const canvas = sheetRef.current;
    if (!canvas) return;
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `${layout.sheetCode}-omr-sheet.png`;
    a.click();
  };

  const simulateCamera = () => {
    const demo = makeDemoCapture({ frameW: 900, jitter: 0.05, layout });
    const canvas = camRef.current;
    if (!demo || !canvas) return;
    canvas.width = demo.frame.width;
    canvas.height = demo.frame.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.putImageData(demo.frame, 0, 0);

    const small = downscale(demo.frame, 300);
    const det = detectSheetCorners(small);
    const sx = canvas.width / small.width;
    const sy = canvas.height / small.height;

    if (det.points) {
      ctx.beginPath();
      det.points.forEach((p, i) => {
        const x = p.x * sx;
        const y = p.y * sy;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.strokeStyle = det.ok ? "#34d399" : "#fbbf24";
      ctx.lineWidth = 3;
      ctx.stroke();
      det.points.forEach((p) => {
        ctx.beginPath();
        ctx.arc(p.x * sx, p.y * sy, 7, 0, Math.PI * 2);
        ctx.fillStyle = det.ok ? "#34d399" : "#fbbf24";
        ctx.fill();
      });
    }
    setCamInfo(
      det.ok
        ? `locked · marks 4/4 · quality ${(det.quality * 100).toFixed(0)}% · area ${(det.areaRatio * 100).toFixed(1)}% · reason ${det.reason}${demo.roll ? ` · roll read target ${demo.roll}` : ""}`
        : `not locked · marks ${det.marksFound}/4 · reason ${det.reason}`,
    );
  };

  const geometry = [
    { k: "layout", v: `${layout.id} · ${layout.name}` },
    { k: "reference resolution", v: `${layout.sheetW} × ${layout.sheetH} px (A4 @150 dpi)` },
    { k: "aspect", v: layout.aspect.toFixed(5) },
    {
      k: "registration marks",
      v: layout.cornerMarks.map((m) => `${m.id}(${m.cx.toFixed(3)}, ${m.cy.toFixed(3)})`).join("  "),
    },
    { k: "mark size", v: `${(layout.markSize * layout.sheetW).toFixed(0)} px ≈ 12 mm square` },
    { k: "grid", v: `${layout.columns} columns × ${layout.rowsPerColumn} rows × ${layout.options} options = ${layout.totalQuestions * layout.options} bubbles` },
    {
      k: "row pitch",
      v: `${(layout.grid.rowPitchY * layout.sheetH).toFixed(2)} px ≈ ${(layout.grid.rowPitchY * 297).toFixed(1)} mm`,
    },
    {
      k: "bubble radius",
      v: `${(layout.grid.bubbleR * layout.sheetW).toFixed(2)} px ≈ ${(layout.grid.bubbleR * 210).toFixed(2)} mm (Ø ${(2 * layout.grid.bubbleR * 210).toFixed(1)} mm)`,
    },
    {
      k: "column origins",
      v: `x ${layout.grid.firstBubbleX.map((x) => x.toFixed(3)).join(" / ")} · first row y ${layout.grid.firstRowY.toFixed(3)}`,
    },
    ...(layout.roll
      ? [
          {
            k: "roll grid",
            v: `${layout.roll.digits} digits × 10 bubbles · x ${layout.roll.columnX.map((x) => x.toFixed(3)).join(" / ")} · top y ${layout.roll.topY.toFixed(3)} · pitch ${(layout.roll.rowPitchY * 297).toFixed(2)} mm`,
          },
        ]
      : []),
  ];

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div>
            <h2 className="text-[13px] font-semibold text-chalk">Printable OMR template</h2>
            <p className="hud mt-0.5 text-[10px] text-mist">
              {layout.sheetCode} · rendered from the same geometry the reader uses
            </p>
          </div>
          <div className="no-print flex gap-2">
            <button
              onClick={downloadPng}
              className="rounded-lg border border-line bg-panel px-3 py-1.5 text-[12px] text-mist transition hover:text-chalk"
            >
              Download PNG
            </button>
            <button
              onClick={() => window.print()}
              className="rounded-lg bg-accent px-3 py-1.5 text-[12px] font-semibold text-ink transition hover:bg-accent-2"
            >
              Print
            </button>
          </div>
        </div>
        <div className="print-area bg-white p-4">
          <canvas ref={sheetRef} className="mx-auto block h-auto w-full max-w-[720px] shadow-2xl" />
        </div>
      </div>

      <div className="no-print space-y-4">
        <div className="card p-4">
          <h3 className="text-[13px] font-semibold text-chalk">Pre-fill student header</h3>
          <p className="mt-1 text-[12px] text-mist">
            Optional — used when the teacher prints personalised sheets per roll number.
          </p>
          <div className="mt-3 grid gap-2">
            <input
              value={roll}
              onChange={(e) => setRoll(e.target.value)}
              placeholder="Roll no (e.g. 10A-14)"
              className="hud rounded-lg border border-line bg-ink px-3 py-2 text-[12px] text-chalk outline-none focus:border-accent/60"
            />
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Student name"
              className="rounded-lg border border-line bg-ink px-3 py-2 text-[12px] text-chalk outline-none focus:border-accent/60"
            />
            <input
              value={cls}
              onChange={(e) => setCls(e.target.value)}
              placeholder="Class"
              className="hud rounded-lg border border-line bg-ink px-3 py-2 text-[12px] text-chalk outline-none focus:border-accent/60"
            />
          </div>
        </div>

        <div className="card p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13px] font-semibold text-chalk">Detector self-test</h3>
            <button
              onClick={simulateCamera}
              className="rounded-lg border border-accent/35 bg-accent/10 px-3 py-1.5 text-[12px] font-medium text-accent transition hover:bg-accent/20"
            >
              Run synthetic capture
            </button>
          </div>
          <p className="mt-1 text-[12px] text-mist">
            Renders this sheet on a desk background with perspective jitter, then runs the
            live corner detector on it.
          </p>
          <div className="mt-3 overflow-hidden rounded-xl border border-line bg-black">
            <canvas ref={camRef} className="block h-auto w-full" />
          </div>
          {camInfo && <div className="hud mt-2 text-[10.5px] text-good">{camInfo}</div>}
        </div>

        <div className="card p-4">
          <h3 className="text-[13px] font-semibold text-chalk">Sheet geometry</h3>
          <dl className="mt-2 space-y-1.5">
            {geometry.map((g) => (
              <div key={g.k} className="grid grid-cols-[130px_minmax(0,1fr)] gap-2 text-[11.5px]">
                <dt className="hud text-mist/80">{g.k}</dt>
                <dd className="hud break-words text-chalk/90">{g.v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}
