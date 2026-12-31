import {
  bubbleCenterNormL,
  CLASSIC,
  cornerMarksPxL,
  rollBubbleCenterL,
  slotForL,
  type SheetLayoutDef,
} from "./layouts";

export type RenderSheetOptions = {
  /** 100 x 4 measured fill ratios — reproduces a scanned sheet pixel-accurately */
  fills?: number[][] | null;
  /** APME roll grid: digits x 10 fill ratios */
  rollFills?: number[][] | null;
  fillThreshold?: number;
  rollNumber?: string;
  studentName?: string;
  className?: string;
  layout?: SheetLayoutDef;
  compact?: boolean;
};

/**
 * Draws the OMR template (or a reproduction of a scanned sheet) into a 2D
 * context at width `W`. Works for every layout in layouts.ts — classic 2x50
 * and the APME 4x25 sheet with the 3-digit roll-number bubble grid.
 *
 * The Flutter app ships the identical drawing code (`omr_sheet_painter.dart`)
 * so teachers can print the sheet straight from the phone via `printing`.
 */
export function renderSheet(
  ctx: CanvasRenderingContext2D,
  W: number,
  opts: RenderSheetOptions = {},
) {
  const L = opts.layout ?? CLASSIC;
  const H = Math.round(W / L.aspect);
  const s = W / L.sheetW;
  const px = (v: number) => v * s;
  const threshold = opts.fillThreshold ?? 0.34;

  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // ---- registration marks ------------------------------------------------
  ctx.fillStyle = "#0d0f14";
  for (const m of cornerMarksPxL(W, L)) {
    ctx.fillRect(m.x - m.size / 2, m.y - m.size / 2, m.size, m.size);
  }

  // ---- edge timing ticks (rejected by the detector's aspect filter) ------
  ctx.fillStyle = "#20242c";
  const tickW = px(14);
  const tickH = px(4);
  for (let i = 0; i < 25; i++) {
    const y = H * (0.14 + (i * 0.72) / 24);
    ctx.fillRect(px(16), y - tickH / 2, tickW, tickH);
    ctx.fillRect(W - px(16) - tickW, y - tickH / 2, tickW, tickH);
  }

  // ---- header ------------------------------------------------------------
  const cx = W / 2;
  ctx.fillStyle = "#0d0f14";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `800 ${px(40)}px Inter, Helvetica, Arial, sans-serif`;
  ctx.fillText(L.header.title, cx, H * 0.088);
  ctx.font = `600 ${px(19)}px Inter, Helvetica, Arial, sans-serif`;
  ctx.fillStyle = "#3a4150";
  ctx.fillText(L.header.subtitle, cx, H * 0.104);

  ctx.textAlign = "left";
  ctx.font = `600 ${px(15)}px ui-monospace, Menlo, monospace`;
  ctx.fillStyle = "#5b6474";
  ctx.fillText(`SHEET ${L.sheetCode}`, px(96), H * 0.075);
  ctx.fillText(
    `${L.totalQuestions} Q × ${L.options} OPT · ${L.columns}×${L.rowsPerColumn}`,
    px(96),
    H * 0.091,
  );

  // barcode strip
  let hash = 2166136261;
  for (let i = 0; i < L.sheetCode.length; i++) {
    hash ^= L.sheetCode.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  let bx = px(96);
  ctx.fillStyle = "#0d0f14";
  for (let i = 0; i < 46; i++) {
    hash = (Math.imul(hash, 1103515245) + 12345) >>> 0;
    const bw = px(2 + (hash % 4));
    if (i % 2 === 0) ctx.fillRect(bx, H * 0.108, bw, px(26));
    bx += bw + px(2.5);
  }

  // ---- roll number bubble grid (APME) ------------------------------------
  if (L.roll) {
    const r = L.roll;
    const gx0 = (r.labelX - 0.02) * W;
    const gx1 = (r.columnX[r.columnX.length - 1] + 0.02) * W;
    const gy0 = (r.topY - 0.030) * H;
    const gy1 = (r.topY + 9 * r.rowPitchY + 0.030) * H;
    ctx.strokeStyle = "#8f98a8";
    ctx.lineWidth = px(1.6);
    ctx.strokeRect(gx0, gy0, gx1 - gx0, gy1 - gy0);
    ctx.fillStyle = "#6b7484";
    ctx.font = `600 ${px(12)}px ui-monospace, Menlo, monospace`;
    ctx.fillText("ROLL NUMBER (001-999)", gx0, gy0 - px(7));

    const rr = r.bubbleR * W;
    ctx.textAlign = "center";
    ctx.fillStyle = "#3a4150";
    ctx.font = `700 ${px(13)}px ui-monospace, Menlo, monospace`;
    for (let d = 0; d < r.digits; d++) {
      ctx.fillText(`D${d + 1}`, r.columnX[d] * W, gy0 + px(12));
    }
    ctx.textAlign = "right";
    for (let v = 0; v <= 9; v++) {
      const c = rollBubbleCenterL(L, 0, v);
      ctx.fillText(String(v), (r.labelX - 0.006) * W, c.y * H + px(4));
    }
    for (let d = 0; d < r.digits; d++) {
      for (let v = 0; v <= 9; v++) {
        const c = rollBubbleCenterL(L, d, v);
        const x = c.x * W;
        const y = c.y * H;
        const fill = opts.rollFills?.[d]?.[v];
        ctx.beginPath();
        ctx.arc(x, y, rr, 0, Math.PI * 2);
        if (fill !== undefined && fill >= threshold) {
          ctx.fillStyle = "#0d0f14";
          ctx.fill();
        }
        ctx.strokeStyle = "#2b3140";
        ctx.lineWidth = px(1.4);
        ctx.stroke();
      }
    }
    ctx.textAlign = "left";
  }

  // ---- student header boxes ----------------------------------------------
  const boxes = [
    { label: "STUDENT NAME (CAPITALS)", value: opts.studentName ?? "", x: 0.075, w: L.roll ? 0.60 : 0.4, y: 0.132 },
    { label: "CLASS", value: opts.className ?? "X", x: L.roll ? 0.69 : 0.755, w: 0.09, y: 0.132 },
    { label: "EXAM DATE", value: "", x: 0.075, w: 0.3, y: L.roll ? 0.175 : 0.132 },
    { label: "SUBJECT", value: "MATHEMATICS", x: 0.4, w: 0.3, y: L.roll ? 0.175 : 0.132 },
  ];
  for (const b of boxes) {
    const x = b.x * W;
    const w = b.w * W;
    const y = b.y * H;
    const h = px(46);
    ctx.strokeStyle = "#8f98a8";
    ctx.lineWidth = px(1.6);
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = "#6b7484";
    ctx.font = `600 ${px(12)}px ui-monospace, Menlo, monospace`;
    ctx.fillText(b.label, x + px(8), y - px(7));
    if (b.value) {
      ctx.fillStyle = "#111827";
      ctx.font = `700 ${px(22)}px ui-monospace, Menlo, monospace`;
      ctx.fillText(b.value.slice(0, 30), x + px(10), y + h - px(13));
    }
  }

  // instructions
  ctx.fillStyle = "#6b7484";
  ctx.font = `500 ${px(13.5)}px Inter, Helvetica, Arial, sans-serif`;
  const rulesTop = L.roll ? 0.222 : 0.172;
  L.header.rules.forEach((rule, i) => {
    ctx.fillText(`• ${rule}`, px(96), H * rulesTop + i * px(19));
  });

  // ---- question grid -----------------------------------------------------
  const gridTop = L.roll ? 0.262 : 0.178;
  const gridBottom = 0.925;
  // column separators
  ctx.strokeStyle = "#c9d0dc";
  ctx.lineWidth = px(1.2);
  ctx.beginPath();
  for (let c = 1; c < L.columns; c++) {
    const x = ((L.grid.labelX[c] + L.grid.firstBubbleX[c]) / 2) * W;
    ctx.moveTo(x, H * gridTop);
    ctx.lineTo(x, H * gridBottom);
  }
  ctx.stroke();

  const bubbleR = L.grid.bubbleR * W;

  for (let col = 0; col < L.columns; col++) {
    ctx.fillStyle = "#3a4150";
    ctx.font = `700 ${px(15)}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = "center";
    for (let o = 0; o < L.options; o++) {
      const x = (L.grid.firstBubbleX[col] + o * L.grid.optionPitchX) * W;
      ctx.fillText(L.optionLabels[o], x, (L.grid.firstRowY - L.grid.rowPitchY * 0.85) * H);
    }
    ctx.textAlign = "right";
    ctx.fillText("Q", L.grid.labelX[col] * W + px(12), (L.grid.firstRowY - L.grid.rowPitchY * 0.85) * H);
    ctx.textAlign = "left";
  }

  for (let q = 1; q <= L.totalQuestions; q++) {
    const { col, row } = slotForL(L, q);
    const y = (L.grid.firstRowY + row * L.grid.rowPitchY) * H;

    ctx.fillStyle = "#232936";
    ctx.font = `600 ${px(15)}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = "right";
    ctx.fillText(String(q).padStart(2, "0"), L.grid.labelX[col] * W + px(14), y + px(5));
    ctx.textAlign = "left";

    if (!opts.compact && row % 2 === 1) {
      ctx.fillStyle = "rgba(148,163,184,0.07)";
      ctx.fillRect(
        (L.grid.labelX[col] - 0.02) * W,
        y - L.grid.rowPitchY * H * 0.46,
        (L.grid.firstBubbleX[col] + (L.options - 1) * L.grid.optionPitchX + 0.02 - L.grid.labelX[col] + 0.02) * W,
        L.grid.rowPitchY * H * 0.92,
      );
    }

    for (let o = 0; o < L.options; o++) {
      const x = (L.grid.firstBubbleX[col] + o * L.grid.optionPitchX) * W;
      const fill = opts.fills?.[q - 1]?.[o];
      ctx.beginPath();
      ctx.arc(x, y, bubbleR, 0, Math.PI * 2);
      if (fill !== undefined && fill >= threshold) {
        ctx.fillStyle = fill >= threshold * 1.6 ? "#0d0f14" : "#5b6474";
        ctx.fill();
      } else if (fill !== undefined && fill >= threshold * 0.55) {
        ctx.fillStyle = "#b9c1cf";
        ctx.fill();
      }
      ctx.strokeStyle = "#2b3140";
      ctx.lineWidth = px(1.7);
      ctx.stroke();
    }
  }

  // ---- footer ------------------------------------------------------------
  ctx.strokeStyle = "#c9d0dc";
  ctx.lineWidth = px(1.2);
  ctx.beginPath();
  ctx.moveTo(W * 0.075, H * 0.933);
  ctx.lineTo(W * 0.925, H * 0.933);
  ctx.stroke();

  ctx.fillStyle = "#6b7484";
  ctx.font = `600 ${px(13)}px ui-monospace, Menlo, monospace`;
  ctx.textAlign = "left";
  ctx.fillText(
    `${L.sheetCode} · A4 ${L.sheetW}×${L.sheetH}px @150dpi · ${L.columns} cols × ${L.rowsPerColumn} rows${L.roll ? " · roll bubbles" : ""}`,
    W * 0.075,
    H * 0.944,
  );
  ctx.textAlign = "right";
  ctx.fillText("DO NOT FOLD · DO NOT STAPLE", W * 0.925, H * 0.944);
  ctx.textAlign = "left";

  ctx.restore();
  return { width: W, height: H };
}

/** sheet ImageData at a given width (used to synthesise camera frames) */
export function renderSheetToImageData(W: number, opts: RenderSheetOptions = {}) {
  const L = opts.layout ?? CLASSIC;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = Math.round(W / L.aspect);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  renderSheet(ctx, W, opts);
  return { canvas, ctx, imageData: ctx.getImageData(0, 0, canvas.width, canvas.height) };
}
