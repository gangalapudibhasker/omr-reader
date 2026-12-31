/**
 * On-device database for the WEB demo build.
 *
 * In the Flutter app this layer is Isar/SQLite (`omr_local_db.dart`); here it
 * is a localStorage backed mirror with the identical shape so the offline ->
 * cloud sync flow can be demonstrated end to end in the browser:
 *
 *   capture -> write local row -> queue sync op -> "Sync to Cloud" -> POST
 *
 * Everything is namespaced under a single key and every write is idempotent.
 */

export type LocalScan = {
  id: string;
  rollNumber: string;
  studentName: string;
  className: string;
  answers: string;
  fillMatrix: number[][] | null;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  ambiguousCount: number;
  score: number;
  scorePercent: number;
  avgConfidence: number;
  detectionQuality: number;
  status: "draft" | "verified" | "synced";
  captureMode: "camera" | "demo" | "upload" | "manual";
  deviceInfo: string;
  processingMs: number;
  capturedAt: string;
  createdAt: string;
};

export type QueueOp = {
  id: string;
  op: "upsert_scan" | "upsert_key";
  entityId: string;
  payload: unknown;
  createdAt: string;
  attempts: number;
  lastError?: string;
};

export type DeviceDB = {
  deviceId: string;
  deviceLabel: string;
  answerKey: { answers: string; name: string; sheetCode: string; updatedAt: string } | null;
  scans: LocalScan[];
  queue: QueueOp[];
  lastSyncAt: string | null;
  lastSyncResult: string | null;
};

const DB_KEY = "omrpro.device.db.v2";

function uuid() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `id-${Math.random().toString(36).slice(2)}-${Date.now()}`;
}

function emptyDB(): DeviceDB {
  return {
    deviceId: uuid(),
    deviceLabel: "Unknown device",
    answerKey: null,
    scans: [],
    queue: [],
    lastSyncAt: null,
    lastSyncResult: null,
  };
}

export function isBrowser() {
  return typeof window !== "undefined";
}

export function loadDB(): DeviceDB {
  if (!isBrowser()) return emptyDB();
  try {
    const raw = window.localStorage.getItem(DB_KEY);
    if (!raw) {
      const db = emptyDB();
      db.deviceLabel = detectDeviceLabel();
      window.localStorage.setItem(DB_KEY, JSON.stringify(db));
      return db;
    }
    const parsed = JSON.parse(raw) as DeviceDB;
    return { ...emptyDB(), ...parsed };
  } catch {
    return emptyDB();
  }
}

export function saveDB(db: DeviceDB) {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch {
    /* quota / private mode - ignore, cloud copy still authoritative */
  }
}

export function detectDeviceLabel() {
  if (!isBrowser()) return "Unknown device";
  const ua = navigator.userAgent;
  const os = /Android/i.test(ua)
    ? "Android"
    : /iPhone|iPad|iPod/i.test(ua)
      ? "iOS"
      : /Windows/i.test(ua)
        ? "Windows"
        : /Mac OS X/i.test(ua)
          ? "macOS"
          : /Linux/i.test(ua)
            ? "Linux"
            : "Unknown OS";
  const mobile = /Mobi|Android|iPhone/i.test(ua) ? " · phone" : " · desktop";
  return `${os}${mobile} (${navigator.platform || "web"})`;
}

export function enqueue(db: DeviceDB, op: QueueOp["op"], entityId: string, payload: unknown) {
  db.queue = db.queue.filter((q) => !(q.op === op && q.entityId === entityId));
  db.queue.push({
    id: uuid(),
    op,
    entityId,
    payload,
    createdAt: new Date().toISOString(),
    attempts: 0,
  });
}

export function putLocalScan(db: DeviceDB, scan: LocalScan) {
  const idx = db.scans.findIndex((s) => s.id === scan.id);
  if (idx >= 0) db.scans[idx] = scan;
  else db.scans.unshift(scan);
  saveDB(db);
}

export function pendingCount(db: DeviceDB) {
  return db.queue.length;
}

export function isOnline() {
  return isBrowser() ? navigator.onLine : true;
}
