import { NextResponse } from "next/server";
import { db } from "@/db";
import { scans, syncBatches } from "@/db/schema";
import { sql } from "drizzle-orm";
import { TOTAL_QUESTIONS } from "@/lib/omr/layout";
import { getActiveKey } from "@/lib/seed";
import { scoreSheet } from "@/lib/scoring";

export const dynamic = "force-dynamic";

type SyncRecord = {
  op?: string;
  entityId?: string;
  payload?: Record<string, unknown> & { id?: string };
};

/**
 * POST /api/sync — receives an offline batch from a device (the "Sync to
 * Cloud" button). Every record is upserted by its local id, so a retry after a
 * half-finished upload never creates duplicates.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    deviceId?: string;
    deviceLabel?: string;
    records?: SyncRecord[];
  };

  const deviceId = body.deviceId ?? "unknown-device";
  const records = Array.isArray(body.records) ? body.records : [];
  const key = await getActiveKey();

  let accepted = 0;
  let rejected = 0;
  const results: { localId: string; cloudId: string | null; status: string; error?: string }[] = [];

  for (const rec of records) {
    const localId = String(rec.entityId ?? rec.payload?.id ?? "");
    try {
      if (rec.op === "upsert_scan") {
        const p = (rec.payload ?? {}) as Record<string, unknown>;
        const answers = String(p.answers ?? "")
          .toUpperCase()
          .replace(/[^ABCD*]/g, "-")
          .padEnd(TOTAL_QUESTIONS, "-")
          .slice(0, TOTAL_QUESTIONS);
        const scored = key ? scoreSheet(answers, key.answers) : null;
        const id = String(p.id ?? localId);
        if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("bad local id");

        const values = {
          id,
          rollNumber: String(p.rollNumber ?? "UNASSIGNED"),
          studentName: String(p.studentName ?? ""),
          className: String(p.className ?? "10-A"),
          answerKeyId: key?.id ?? null,
          sheetCode: String(p.sheetCode ?? key?.sheetCode ?? "MATH10-OMR-V1"),
          answers,
          fillMatrix: Array.isArray(p.fillMatrix) ? (p.fillMatrix as number[][]) : null,
          correctCount: scored?.correct ?? Number(p.correctCount ?? 0),
          wrongCount: scored?.wrong ?? Number(p.wrongCount ?? 0),
          unansweredCount: scored?.unanswered ?? Number(p.unansweredCount ?? 0),
          ambiguousCount: scored?.ambiguous ?? Number(p.ambiguousCount ?? 0),
          score: scored?.score ?? Number(p.score ?? 0),
          scorePercent: scored?.scorePercent ?? Number(p.scorePercent ?? 0),
          avgConfidence: Number(p.avgConfidence ?? 0),
          detectionQuality: Number(p.detectionQuality ?? 0),
          status: (p.status === "draft" ? "draft" : "verified") as "draft" | "verified",
          captureMode: (["camera", "demo", "upload", "manual"] as const).includes(
            p.captureMode as "camera",
          )
            ? (p.captureMode as "camera")
            : "camera",
          deviceInfo: String(p.deviceInfo ?? deviceId),
          processingMs: Number(p.processingMs ?? 0),
          capturedAt: p.capturedAt ? new Date(String(p.capturedAt)) : new Date(),
          verifiedAt: new Date(),
          syncedAt: new Date(),
          updatedAt: new Date(),
        };

        await db
          .insert(scans)
          .values(values)
          .onConflictDoUpdate({ target: scans.id, set: values });

        accepted++;
        results.push({ localId, cloudId: id, status: "synced" });
      } else {
        rejected++;
        results.push({ localId, cloudId: null, status: "rejected", error: `unknown op ${rec.op}` });
      }
    } catch (err) {
      rejected++;
      results.push({
        localId,
        cloudId: null,
        status: "rejected",
        error: err instanceof Error ? err.message : "error",
      });
    }
  }

  await db.insert(syncBatches).values({
    deviceId,
    deviceLabel: body.deviceLabel ?? null,
    recordsPushed: records.length,
    recordsAccepted: accepted,
    recordsRejected: rejected,
    payload: { results },
    status: rejected ? "partial" : "ok",
  });

  const recent = await db
    .select()
    .from(syncBatches)
    .orderBy(sql`${syncBatches.createdAt} desc`)
    .limit(8);

  return NextResponse.json({
    accepted,
    rejected,
    results,
    syncedAt: new Date().toISOString(),
    history: recent.map((b) => ({
      id: b.id,
      deviceId: b.deviceId,
      deviceLabel: b.deviceLabel,
      recordsPushed: b.recordsPushed,
      recordsAccepted: b.recordsAccepted,
      recordsRejected: b.recordsRejected,
      status: b.status,
      createdAt: b.createdAt,
    })),
  });
}

export async function GET() {
  const recent = await db
    .select()
    .from(syncBatches)
    .orderBy(sql`${syncBatches.createdAt} desc`)
    .limit(20);
  return NextResponse.json({ history: recent });
}
