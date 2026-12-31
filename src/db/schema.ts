import {
  boolean,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Cloud mirror of the on-device (SQLite/Isar) OMR schema.
 * The mobile app keeps the exact same tables locally and pushes rows up
 * through the /api/sync endpoint when a connection becomes available.
 */

export const scanStatusEnum = pgEnum("scan_status", [
  "draft",
  "verified",
  "synced",
  "archived",
]);

export const captureModeEnum = pgEnum("capture_mode", [
  "camera",
  "demo",
  "upload",
  "manual",
]);

/** Master answer keys (teacher defined). One row per exam paper. */
export const answerKeys = pgTable("answer_keys", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  examTitle: text("exam_title").notNull(),
  subject: text("subject").notNull().default("Mathematics"),
  gradeLevel: text("grade_level").notNull().default("Grade 10"),
  sheetCode: text("sheet_code").notNull().default("MATH10-OMR-V1"),
  totalQuestions: integer("total_questions").notNull().default(100),
  optionsPerQuestion: integer("options_per_question").notNull().default(4),
  /** 100 characters, each one of A/B/C/D */
  answers: text("answers").notNull(),
  /** marking scheme */
  correctMark: real("correct_mark").notNull().default(1),
  negativeMark: real("negative_mark").notNull().default(0),
  isActive: boolean("is_active").notNull().default(false),
  createdBy: text("created_by").notNull().default("teacher"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** One scanned OMR sheet = one student attempt. */
export const scans = pgTable("scans", {
  id: uuid("id").defaultRandom().primaryKey(),
  rollNumber: text("roll_number").notNull(),
  studentName: text("student_name").notNull().default(""),
  className: text("class_name").notNull().default("10-A"),
  answerKeyId: uuid("answer_key_id").references(() => answerKeys.id, {
    onDelete: "set null",
  }),
  sheetCode: text("sheet_code").notNull().default("MATH10-OMR-V1"),
  /** 100 chars: A-D for a filled bubble, '-' blank, '*' double/multiple mark */
  answers: text("answers").notNull(),
  /** 100 x 4 matrix of measured bubble fill ratios (0..1) for audit + UI */
  fillMatrix: jsonb("fill_matrix").$type<number[][] | null>(),
  correctCount: integer("correct_count").notNull().default(0),
  wrongCount: integer("wrong_count").notNull().default(0),
  unansweredCount: integer("unanswered_count").notNull().default(0),
  ambiguousCount: integer("ambiguous_count").notNull().default(0),
  score: real("score").notNull().default(0),
  scorePercent: real("score_percent").notNull().default(0),
  avgConfidence: real("avg_confidence").notNull().default(0),
  detectionQuality: real("detection_quality").notNull().default(0),
  status: scanStatusEnum("status").notNull().default("draft"),
  captureMode: captureModeEnum("capture_mode").notNull().default("camera"),
  deviceInfo: text("device_info"),
  processingMs: integer("processing_ms").notNull().default(0),
  teacherNotes: text("teacher_notes"),
  capturedAt: timestamp("captured_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  syncedAt: timestamp("synced_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/** Server side log of every offline -> cloud sync batch pushed by a device. */
export const syncBatches = pgTable("sync_batches", {
  id: uuid("id").defaultRandom().primaryKey(),
  deviceId: text("device_id").notNull(),
  deviceLabel: text("device_label"),
  recordsPushed: integer("records_pushed").notNull().default(0),
  recordsAccepted: integer("records_accepted").notNull().default(0),
  recordsRejected: integer("records_rejected").notNull().default(0),
  payload: jsonb("payload").$type<Record<string, unknown> | null>(),
  status: text("status").notNull().default("ok"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type AnswerKey = typeof answerKeys.$inferSelect;
export type Scan = typeof scans.$inferSelect;
export type SyncBatch = typeof syncBatches.$inferSelect;
