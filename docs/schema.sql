PRAGMA foreign_keys = ON;

-- 1. Exam metadata & marking scheme
CREATE TABLE IF NOT EXISTS exams (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  subject         TEXT NOT NULL DEFAULT 'Mathematics',
  grade           TEXT NOT NULL DEFAULT '10',
  total_questions INTEGER NOT NULL DEFAULT 100,
  marks_correct   REAL NOT NULL DEFAULT 1.0,
  marks_wrong     REAL NOT NULL DEFAULT 0.0,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  sync_status     TEXT NOT NULL DEFAULT 'pending'
);

-- 2. Official answer key (100 rows per exam)
CREATE TABLE IF NOT EXISTS answer_keys (
  exam_id         TEXT NOT NULL,
  question_number INTEGER NOT NULL CHECK (question_number BETWEEN 1 AND 100),
  correct_option  TEXT NOT NULL CHECK (correct_option IN ('A', 'B', 'C', 'D')),
  updated_at      INTEGER NOT NULL,
  PRIMARY KEY (exam_id, question_number),
  FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
);

-- 3. Scanned student sheet results
CREATE TABLE IF NOT EXISTS scan_results (
  id                  TEXT PRIMARY KEY,
  exam_id             TEXT NOT NULL,
  student_roll_no     TEXT NOT NULL,
  student_name        TEXT,
  total_correct       INTEGER NOT NULL,
  total_wrong         INTEGER NOT NULL,
  total_blank         INTEGER NOT NULL,
  total_multiple      INTEGER NOT NULL,
  score               REAL NOT NULL,
  flagged_count        INTEGER NOT NULL DEFAULT 0,
  warped_image_path    TEXT,
  name_crop_image_path TEXT,
  verified_by_teacher  INTEGER NOT NULL DEFAULT 0,
  scanned_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL,
  sync_status         TEXT NOT NULL DEFAULT 'pending',
  last_sync_error     TEXT,
  FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
);

-- 4. Per-question bubble extraction & teacher overrides
CREATE TABLE IF NOT EXISTS scan_answers (
  scan_id          TEXT NOT NULL,
  question_number  INTEGER NOT NULL CHECK (question_number BETWEEN 1 AND 100),
  detected_option  TEXT CHECK (detected_option IN ('A', 'B', 'C', 'D') OR detected_option IS NULL),
  final_option     TEXT CHECK (final_option IN ('A', 'B', 'C', 'D') OR final_option IS NULL),
  status           TEXT NOT NULL,
  confidence       REAL NOT NULL,
  fill_ratios_json TEXT NOT NULL,
  is_overridden    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (scan_id, question_number),
  FOREIGN KEY (scan_id) REFERENCES scan_results(id) ON DELETE CASCADE
);

-- 5. Transactional outbox for reliable offline-first cloud sync
CREATE TABLE IF NOT EXISTS sync_queue (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type  TEXT NOT NULL,
  entity_id    TEXT NOT NULL,
  operation    TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  retry_count  INTEGER NOT NULL DEFAULT 0,
  last_error   TEXT,
  created_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_results_exam_roll ON scan_results(exam_id, student_roll_no);
CREATE INDEX IF NOT EXISTS idx_results_sync      ON scan_results(sync_status);
CREATE INDEX IF NOT EXISTS idx_sync_queue_type   ON sync_queue(entity_type, created_at);

-- 6. App settings (Google Sheet Apps Script URL & auto-sync toggle)
CREATE TABLE IF NOT EXISTS app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
