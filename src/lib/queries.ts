import { db } from "@/db";
import { answerKeys, scans } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { getActiveKey, ensureSeed } from "./seed";
import { awardFor, gradeFromPercent, questionAnalysis, rankRows } from "./scoring";

export async function getStats() {
  const key = await getActiveKey();
  const rows = await db.select().from(scans).orderBy(desc(scans.capturedAt));

  const scored = rows.filter((r) => r.status !== "draft");
  const avg = scored.length
    ? Math.round((scored.reduce((a, r) => a + r.scorePercent, 0) / scored.length) * 10) / 10
    : 0;
  const high = scored.length ? Math.max(...scored.map((r) => r.scorePercent)) : 0;
  const low = scored.length ? Math.min(...scored.map((r) => r.scorePercent)) : 0;

  const classes = Array.from(new Set(rows.map((r) => r.className))).sort();
  const perClass = classes.map((c) => {
    const all = rows.filter((r) => r.className === c);
    const list = all.filter((r) => r.status !== "draft");
    return {
      className: c,
      sheets: all.length,
      students: list.length,
      mean: list.length
        ? Math.round((list.reduce((a, r) => a + r.scorePercent, 0) / list.length) * 10) / 10
        : 0,
      drafts: all.filter((r) => r.status === "draft").length,
    };
  });

  const bands = [
    { label: "90–100 · A1/A2", min: 90, max: 101, tone: "good" },
    { label: "70–89 · B1/B2", min: 70, max: 90, tone: "accent" },
    { label: "50–69 · C1/C2", min: 50, max: 70, tone: "warn" },
    { label: "33–49 · D", min: 33, max: 50, tone: "warn" },
    { label: "0–32 · E", min: -1, max: 33, tone: "bad" },
  ].map((b) => ({
    label: b.label,
    tone: b.tone,
    count: scored.filter((r) => r.scorePercent >= b.min && r.scorePercent < b.max).length,
  }));

  const analysis = key ? questionAnalysis(scored.map((r) => r.answers), key.answers) : [];

  const ranked = rankRows(rows).map((r) => ({
    ...r,
    award: awardFor(r.rank),
    grade: gradeFromPercent(r.scorePercent).grade,
  }));

  return {
    key,
    rows,
    scored,
    total: rows.length,
    drafts: rows.filter((r) => r.status === "draft").length,
    verified: scored.length,
    avg,
    high,
    low,
    classes,
    perClass,
    bands,
    avgConfidence: rows.length
      ? Math.round((rows.reduce((a, r) => a + r.avgConfidence, 0) / rows.length) * 100) / 100
      : 0,
    avgProcessing: rows.length
      ? Math.round(rows.reduce((a, r) => a + r.processingMs, 0) / rows.length)
      : 0,
    topicMix: {
      easy: analysis.filter((a) => a.difficulty === "easy").length,
      medium: analysis.filter((a) => a.difficulty === "medium").length,
      hard: analysis.filter((a) => a.difficulty === "hard").length,
    },
    hardest: [...analysis].sort((a, b) => a.accuracy - b.accuracy).slice(0, 10),
    analysis,
    recent: rows.slice(0, 8),
    ranked,
    leaderboard: ranked.slice(0, 10),
  };
}

export type Stats = Awaited<ReturnType<typeof getStats>>;

export async function getScanWithKey(id: string) {
  await ensureSeed();
  const [scan] = await db.select().from(scans).where(eq(scans.id, id)).limit(1);
  if (!scan)
    return { scan: null, key: null, neighbours: { prev: null, next: null }, rankInfo: null };
  const key = scan.answerKeyId
    ? ((await db.select().from(answerKeys).where(eq(answerKeys.id, scan.answerKeyId)).limit(1))[0] ??
      (await getActiveKey()))
    : await getActiveKey();

  const all = await db.select({ id: scans.id }).from(scans).orderBy(scans.className, scans.rollNumber);
  const ids = all.map((a) => a.id);
  const idx = ids.indexOf(id);

  // rank of this sheet among every stored sheet (competition ranking, ties share)
  const every = await db.select().from(scans);
  const ranked = rankRows(every);
  const me = ranked.find((r) => r.id === id);

  return {
    scan,
    key,
    neighbours: {
      prev: idx > 0 ? ids[idx - 1] : null,
      next: idx >= 0 && idx < ids.length - 1 ? ids[idx + 1] : null,
    },
    rankInfo: me ? { rank: me.rank, of: ranked.length, award: awardFor(me.rank) } : null,
  };
}
