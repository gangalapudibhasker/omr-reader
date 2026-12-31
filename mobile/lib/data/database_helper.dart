import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

class DatabaseHelper {
  DatabaseHelper._();
  static final DatabaseHelper instance = DatabaseHelper._();

  static const _dbName = 'omr_reader.db';
  static const _dbVersion = 4;

  Database? _db;

  Future<Database> get database async {
    if (_db != null) return _db!;
    final dbDir = await getDatabasesPath();
    final dbPath = p.join(dbDir, _dbName);
    _db = await openDatabase(
      dbPath,
      version: _dbVersion,
      onConfigure: (db) async {
        await db.execute('PRAGMA foreign_keys = ON');
      },
      onCreate: _onCreate,
      onUpgrade: _onUpgrade,
    );
    return _db!;
  }

  Future<void> _onUpgrade(Database db, int oldVersion, int newVersion) async {
    if (oldVersion < 2) {
      await db.execute('''
        CREATE TABLE IF NOT EXISTS app_settings (
          key   TEXT PRIMARY KEY,
          value TEXT NOT NULL
        )
      ''');
    }
    if (oldVersion < 3) {
      await db.execute(
        'ALTER TABLE scan_results ADD COLUMN name_crop_image_path TEXT',
      );
    }
    if (oldVersion < 4) {
      // v4: student roster (Roll No -> Name) so the name can be auto-filled
      // from a list the teacher types once, and the phone label of the device
      // that scanned each sheet (needed for multi-phone merging).
      await db.execute('''
        CREATE TABLE IF NOT EXISTS students (
          exam_id  TEXT NOT NULL,
          roll_no  TEXT NOT NULL,
          name     TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (exam_id, roll_no)
        )
      ''');
      await db.execute(
        'ALTER TABLE scan_results ADD COLUMN device_label TEXT',
      );
    }
  }

  Future<void> _onCreate(Database db, int version) async {
    await db.execute('''
      CREATE TABLE exams (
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
      )
    ''');

    await db.execute('''
      CREATE TABLE answer_keys (
        exam_id         TEXT NOT NULL,
        question_number INTEGER NOT NULL CHECK (question_number BETWEEN 1 AND 100),
        correct_option  TEXT NOT NULL CHECK (correct_option IN ('A', 'B', 'C', 'D')),
        updated_at      INTEGER NOT NULL,
        PRIMARY KEY (exam_id, question_number),
        FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
      )
    ''');

    await db.execute('''
      CREATE TABLE scan_results (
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
        device_label        TEXT,
        FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE
      )
    ''');

    await db.execute('''
      CREATE TABLE scan_answers (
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
      )
    ''');

    await db.execute('''
      CREATE TABLE sync_queue (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        entity_type  TEXT NOT NULL,
        entity_id    TEXT NOT NULL,
        operation    TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        retry_count  INTEGER NOT NULL DEFAULT 0,
        last_error   TEXT,
        created_at   INTEGER NOT NULL
      )
    ''');

    await db.execute(
      'CREATE INDEX idx_results_exam_roll ON scan_results(exam_id, student_roll_no)',
    );
    await db.execute(
      'CREATE INDEX idx_results_sync ON scan_results(sync_status)',
    );
    await db.execute(
      'CREATE INDEX idx_sync_queue_type ON sync_queue(entity_type, created_at)',
    );
    await db.execute('''
      CREATE TABLE app_settings (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )
    ''');
  }
}
