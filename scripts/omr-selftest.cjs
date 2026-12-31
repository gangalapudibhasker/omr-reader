/* ------------------------------------------------------------------ *
 * OMR engine self-test (plain Node, no browser needed).
 *
 *   npx tsc src/lib/omr/*.ts src/lib/scoring.ts --outDir /tmp/omr \
 *     --module commonjs --target es2022 --lib es2022,dom --skipLibCheck
 *   node scripts/omr-selftest.cjs
 *
 * Rasterises each sheet layout, drops it on a noisy desk with random
 * perspective, runs the production pipeline (detect -> warp -> read)
 * and reports accuracy vs ground truth — for classic 2x50 AND the APME
 * 4x25 sheet with the 3-digit roll-number bubble grid.
 * ------------------------------------------------------------------ */

const OMR = "/tmp/omr/omr";
const SCORE = "/tmp/omr/scoring.js";

globalThis.ImageData = class ImageData {
  constructor(a, b, c) {
    if (a instanceof Uint8ClampedArray) {
      this.data = a;
      this.width = b;
      this.height = c ?? a.length / 4 / b;
    } else {
      this.width = a;
      this.height = b;
      this.data = new Uint8ClampedArray(a * b * 4);
    }
  }
};

const L = require(`${OMR}/layouts.js`);
const I = require(`${OMR}/imaging.js`);
const D = require(`${OMR}/detect.js`);
const R = require(`${OMR}/readSheet.js`);
const S = require(SCORE);

function setPx(img, x, y, v) {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const i = (y * img.width + x) * 4;
  img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 255;
}
function fillRect(img, x, y, w, h, v) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) setPx(img, x + i, y + j, v);
}
function drawDisc(img, cx, cy, r, v) {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r * r) setPx(img, x, y, v);
    }
}
function drawRing(img, cx, cy, r, t, v) {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x - cx, dy = y - cy, d2 = dx * dx + dy * dy;
      if (d2 <= r * r && d2 >= (r - t) * (r - t)) setPx(img, x, y, v);
    }
}
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** rasterise a sheet for any layout, like src/lib/omr/renderSheet.ts */
function makeSheet(layout, W, fills, rollFills, rnd) {
  const H = Math.round(W / layout.aspect);
  const img = new ImageData(W, H);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255; img.data[i + 3] = 255;
  }
  const size = layout.markSize * W;
  for (const m of layout.cornerMarks)
    fillRect(img, m.cx * W - size / 2, m.cy * H - size / 2, size, size, 14);

  // header bars / rules / barcode-ish noise (must be rejected by the detector)
  for (let i = 0; i < 9; i++) fillRect(img, 0.16 * W, (0.078 + i * 0.011) * H, 0.6 * W, 3, 45);
  fillRect(img, 0.09 * W, 0.132 * H, 0.6 * W, 2, 90);
  for (let c = 1; c < layout.columns; c++) {
    const x = ((layout.grid.labelX[c] + layout.grid.firstBubbleX[c]) / 2) * W;
    fillRect(img, x, 0.2 * H, 2, 0.72 * H, 150);
  }
  fillRect(img, 0.075 * W, 0.933 * H, 0.85 * W, 2, 120);
  for (let i = 0; i < 25; i++) {
    const y = H * (0.14 + (i * 0.72) / 24);
    fillRect(img, 0.013 * W, y - 2, 14 * (W / 1240), 4, 30);
    fillRect(img, W - 0.013 * W - 14 * (W / 1240), y - 2, 14 * (W / 1240), 4, 30);
  }
  for (let q = 1; q <= layout.totalQuestions; q++) {
    const s = L.slotForL(layout, q);
    const y = (layout.grid.firstRowY + s.row * layout.grid.rowPitchY) * H;
    fillRect(img, (layout.grid.labelX[s.col] - 0.012) * W, y - 5, 16, 10, 60);
  }

  // roll grid
  if (layout.roll) {
    const r = layout.roll;
    const rr = r.bubbleR * W;
    // box outline (light grey, kept clear of the TR corner mark)
    const x0 = (r.labelX - 0.02) * W, y0 = (r.topY - 0.03) * H;
    const x1 = (r.columnX[r.columnX.length - 1] + 0.02) * W, y1 = (r.topY + 9 * r.rowPitchY + 0.03) * H;
    fillRect(img, x0, y0, x1 - x0, 2, 175); fillRect(img, x0, y1 - 2, x1 - x0, 2, 175);
    fillRect(img, x0, y0, 2, y1 - y0, 175); fillRect(img, x1 - 2, y0, 2, y1 - y0, 175);
    for (let d = 0; d < r.digits; d++)
      for (let v = 0; v <= 9; v++) {
        const c = L.rollBubbleCenterL(layout, d, v);
        const x = c.x * W, y = c.y * H;
        drawRing(img, x, y, rr, Math.max(1.2, rr * 0.16), 40);
        const f = rollFills?.[d]?.[v];
        if (f !== undefined && f > 0.5) drawDisc(img, x, y, rr * 0.85, 18 + rnd() * 20);
      }
  }

  const r = layout.grid.bubbleR * W;
  for (let q = 1; q <= layout.totalQuestions; q++) {
    for (let o = 0; o < layout.options; o++) {
      const c = L.bubbleCenterNormL(layout, q, o);
      const cx = c.x * W, cy = c.y * H;
      drawRing(img, cx, cy, r, Math.max(1.4, r * 0.16), 40);
      const f = fills[q - 1][o];
      if (f > 0.5) drawDisc(img, cx, cy, r * 0.86, 18 + rnd() * 20);
      else if (f > 0.24) drawDisc(img, cx, cy, r * 0.62, 130 + rnd() * 40);
    }
  }
  return img;
}

function downscaleNN(img, tw) {
  const th = Math.max(1, Math.round((tw * img.height) / img.width));
  const out = new ImageData(tw, th);
  for (let y = 0; y < th; y++) {
    const sy = Math.min(img.height - 1, Math.floor((y * img.height) / th));
    for (let x = 0; x < tw; x++) {
      const sx = Math.min(img.width - 1, Math.floor((x * img.width) / tw));
      const si = (sy * img.width + sx) * 4;
      const di = (y * tw + x) * 4;
      out.data[di] = img.data[si]; out.data[di + 1] = img.data[si + 1];
      out.data[di + 2] = img.data[si + 2]; out.data[di + 3] = 255;
    }
  }
  return out;
}

function run(layout, seed, jitter, frameW, sheetRenderW) {
  const rnd = mulberry(seed);
  const n = layout.totalQuestions;
  const fills = [];
  let truth = "";
  for (let q = 0; q < n; q++) {
    const row = [0.06 + rnd() * 0.08, 0.06 + rnd() * 0.08, 0.06 + rnd() * 0.08, 0.06 + rnd() * 0.08];
    const roll = rnd();
    let ans;
    if (roll < 0.84) {
      const o = Math.floor(rnd() * 4);
      row[o] = 0.6 + rnd() * 0.32;
      ans = "ABCD"[o];
    } else if (roll < 0.93) ans = "-";
    else if (roll < 0.97) {
      const o = Math.floor(rnd() * 4);
      const o2 = (o + 1 + Math.floor(rnd() * 3)) % 4;
      row[o] = 0.6 + rnd() * 0.3;
      row[o2] = 0.58 + rnd() * 0.3;
      ans = "*";
    } else {
      const o = Math.floor(rnd() * 4);
      row[o] = 0.26 + rnd() * 0.1;
      ans = "ABCD"[o];
    }
    fills.push(row);
    truth += ans;
  }

  let trueRoll = null;
  let rollFills = null;
  if (layout.roll) {
    rollFills = [];
    trueRoll = "";
    for (let d = 0; d < layout.roll.digits; d++) {
      const digit = Math.floor(rnd() * 10);
      trueRoll += String(digit);
      const col = [];
      for (let v = 0; v <= 9; v++) col.push(v === digit ? 0.62 + rnd() * 0.3 : 0.06 + rnd() * 0.08);
      rollFills.push(col);
    }
  }

  const sheet = makeSheet(layout, sheetRenderW, fills, rollFills, rnd);
  const frameH = Math.round(frameW * 0.78);
  const bg = new ImageData(frameW, frameH);
  for (let i = 0; i < bg.data.length; i += 4) {
    const v = 92 + rnd() * 34;
    bg.data[i] = v * 1.03; bg.data[i + 1] = v; bg.data[i + 2] = v * 0.93; bg.data[i + 3] = 255;
  }
  const sh = frameH * 0.86;
  const sw = sh * layout.aspect;
  const cx = frameW / 2 + (rnd() - 0.5) * frameW * 0.05;
  const cy = frameH / 2;
  const corner = (dx, dy) => ({
    x: cx + (dx * sw) / 2 + (rnd() - 0.5) * sw * jitter,
    y: cy + (dy * sh) / 2 + (rnd() - 0.5) * sh * jitter,
  });
  const trueQuad = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
  const frame = I.warpRegion(sheet, I.fullQuad(sheet.width, sheet.height), trueQuad, frameW, frameH, bg);

  const small = downscaleNN(frame, 300);
  const t0 = Date.now();
  const det = D.detectSheetCorners(small);
  const detectMs = Date.now() - t0;
  if (!det.ok || !det.points) {
    return { layout: layout.id, ok: false, reason: det.reason, marks: det.marksFound, detectMs };
  }
  const sx = frameW / small.width, sy = frameH / small.height;
  const quad = det.points.map((p) => ({ x: p.x * sx, y: p.y * sy }));

  const unit = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  const Htrue = I.homography(unit, trueQuad);
  const trueMarks = layout.cornerMarks.map((m) => I.applyHomography(Htrue, { x: m.cx, y: m.cy }));
  const cornerErr = Math.max(...quad.map((p, i) => Math.hypot(p.x - trueMarks[i].x, p.y - trueMarks[i].y)));

  const t1 = Date.now();
  const dst = L.cornerMarksPxL(900, layout).map((m) => ({ x: m.x, y: m.y }));
  const outH = Math.round(900 / layout.aspect);
  const paper = new ImageData(new Uint8ClampedArray(900 * outH * 4).fill(255), 900, outH);
  const rect = I.warpRegion(frame, quad, dst, 900, outH, paper);
  const read = R.readSheet(rect, {}, layout);
  const readMs = Date.now() - t1;

  let bubbleHits = 0, answerHits = 0;
  const misses = [];
  for (let q = 0; q < n; q++) {
    if (read.answers[q] === truth[q]) answerHits++;
    else misses.push(`Q${q + 1}:${truth[q]}->${read.answers[q]}`);
    for (let o = 0; o < 4; o++) {
      const trueMarked = fills[q][o] >= 0.45;
      const gotMarked = read.fillMatrix[q][o] >= read.threshold;
      if (trueMarked === gotMarked) bubbleHits++;
    }
  }
  const rollOk = layout.roll ? read.roll === trueRoll : null;

  return {
    layout: layout.id, ok: true, detectMs, readMs,
    cornerErr: +cornerErr.toFixed(2), quality: det.quality, threshold: read.threshold,
    answerHits, bubbleAccuracy: +(bubbleHits / (n * 4)).toFixed(4),
    misses: misses.slice(0, 6), rollOk, trueRoll, gotRoll: read.roll,
  };
}

const cases = [
  { layout: L.CLASSIC, seed: 11, jitter: 0.03, frameW: 1000, sheetRenderW: 640 },
  { layout: L.CLASSIC, seed: 43, jitter: 0.02, frameW: 900, sheetRenderW: 700 },
  { layout: L.APME, seed: 27, jitter: 0.06, frameW: 1100, sheetRenderW: 620 },
  { layout: L.APME, seed: 58, jitter: 0.09, frameW: 1200, sheetRenderW: 560 },
  { layout: L.APME, seed: 71, jitter: 0.045, frameW: 1280, sheetRenderW: 600 },
];

let totalAnswers = 0, totalBubbles = 0, failures = 0, rollChecks = 0, rollOkCount = 0;
for (const c of cases) {
  const r = run(c.layout, c.seed, c.jitter, c.frameW, c.sheetRenderW);
  if (!r.ok) {
    failures++;
    console.log(`[${c.layout.id}] seed ${c.seed}: DETECTION FAILED (${r.reason}, marks ${r.marks})`);
    continue;
  }
  totalAnswers += r.answerHits;
  totalBubbles += r.bubbleAccuracy * c.layout.totalQuestions * 4;
  if (r.rollOk !== null) { rollChecks++; if (r.rollOk) rollOkCount++; }
  console.log(
    `[${r.layout.padEnd(7)}] seed ${String(c.seed).padStart(2)} jitter ${c.jitter} · detect ${String(r.detectMs).padStart(2)}ms · warp+read ${String(r.readMs).padStart(3)}ms · corner err ${String(r.cornerErr).padStart(5)}px · quality ${r.quality} · thr ${r.threshold} · answers ${r.answerHits}/100 · bubbles ${(r.bubbleAccuracy * 100).toFixed(1)}%${r.rollOk !== null ? ` · roll ${r.gotRoll} ${r.rollOk ? "✓" : `✗ expected ${r.trueRoll}`}` : ""}`,
  );
  if (r.misses.length) console.log(`   mismatches: ${r.misses.join(" ")}`);
}

console.log("----------------------------------------------------------------");
console.log(
  `AGGREGATE · answers ${totalAnswers}/${cases.length * 100} (${((totalAnswers / (cases.length * 100)) * 100).toFixed(1)}%) · bubbles ${((totalBubbles / (cases.length * 400)) * 100).toFixed(2)}% · detection failures ${failures}/${cases.length} · roll reads ${rollOkCount}/${rollChecks}`,
);

const key = "ABCD".repeat(25);
const perfect = S.scoreSheet(key, key);
const mixed = S.scoreSheet("A".repeat(50) + "-".repeat(48) + "**", key);
console.log(`scoring · perfect: ${perfect.correct}/100, ${perfect.scorePercent}% · mixed: correct ${mixed.correct}, wrong ${mixed.wrong}, blank ${mixed.unanswered}, double ${mixed.ambiguous}`);

const ranked = S.rankRows([
  { id: "a", scorePercent: 95, correctCount: 95 },
  { id: "b", scorePercent: 88, correctCount: 88 },
  { id: "c", scorePercent: 88, correctCount: 88 },
  { id: "d", scorePercent: 60, correctCount: 60 },
]);
console.log("ranking · " + ranked.map((r) => `${r.id}#${r.rank}:${S.awardFor(r.rank)}`).join("  "));
process.exit(failures ? 1 : 0);
