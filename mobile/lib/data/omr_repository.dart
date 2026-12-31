import 'dart:convert';
import 'package:sqflite/sqflite.dart';
import 'package:uuid/uuid.dart';
import '../models/omr_models.dart';
import 'database_helper.dart';

class OmrRepository {
  OmrRepository(this._dbHelper);

  final DatabaseHelper _dbHelper;
  static const _uuid = Uuid();

  Future<Database> get _db => _dbHelper.database;

  // ---------------- Exams ----------------

  Future<Exam> getOrCreateDefaultExam() async {
    final db = await _db;
    final rows = await db.query('exams', orderBy: 'created_at DESC', limit: 1);
    if (rows.isNotEmpty) return Exam.fromDb(rows.first);

    final now = DateTime.now().millisecondsSinceEpoch;
    final exam = Exam(
      id: _uuid.v4(),
      title: 'Grade 10 Math Exam',
      subject: 'Mathematics',
      grade: '10',
      totalQuestions: 100,
      marksCorrect: 1.0,
      marksWrong: 0.0,
      createdAt: now,
      updatedAt: now,
    );

    await db.transaction((txn) async {
      await txn.insert('exams', exam.toDb());
      await txn.insert('sync_queue', {
        'entity_type': 'exam',
        'entity_id': exam.id,
        'operation': 'upsert',
        'payload_json': jsonEncode(exam.toDb()),
        'created_at': now,
      });
    });
    return exam;
  }

  Future<void> saveExam(Exam exam) async {
    final db = await _db;
    final now = DateTime.now().millisecondsSinceEpoch;
    final updated = exam.copyWith(updatedAt: now, syncStatus: 'pending');
    await db.transaction((txn) async {
      await txn.insert(
        'exams',
        updated.toDb(),
        conflictAlgorithm: ConflictAlgorithm.replace,
      );
      await txn.insert('sync_queue', {
        'entity_type': 'exam',
        'entity_id': updated.id,
        'operation': 'upsert',
        'payload_json': jsonEncode(updated.toDb()),
        'created_at': now,
      });
    });
  }

  // ---------------- Student roster (Roll No -> Name) ----------------
  //
  // The most reliable way to get the printed student name is not OCR at all:
  // the teacher types the class list once, and every scan is matched by the
  // roll number that was bubbled on the sheet (which is read very reliably).
  // On-device OCR of the handwritten strip is still used, but only as a
  // fallback when the roll number has no roster entry.

  /// Parses pasted roster text. Accepts "011, G. Dakshayani", "011 - Name",
  /// "011 Name" and tab separated lines. Roll numbers are zero-padded to 3
  /// digits so "7" matches the bubbled roll "007".
  static List<(String, String)> parseRosterText(String text) {
    final out = <(String, String)>[];
    for (final rawLine in text.split(RegExp(r'\r?\n'))) {
      final line = rawLine.trim();
      if (line.isEmpty) continue;
      final m = RegExp(r'^(\d{1,3})\s*[,.:;\-–]?\s+(.+)$').firstMatch(line) ??
          RegExp(r'^(\d{1,3})\s*[,.:;\-–]\s*(.+)$').firstMatch(line);
      if (m == null) continue;
      final roll = _normaliseRoll(m.group(1)!);
      final name = m.group(2)!.trim();
      if (name.isEmpty) continue;
      out.add((roll, name));
    }
    return out;
  }

  static String _normaliseRoll(String raw) =>
      raw.padLeft(3, '0').substring(raw.length > 3 ? raw.length - 3 : 0);

  Future<void> saveStudents(
      String examId, List<(String, String)> students) async {
    if (students.isEmpty) return;
    final db = await _db;
    final now = DateTime.now().millisecondsSinceEpoch;
    final batch = db.batch();
    for (final (roll, name) in students) {
      batch.insert(
        'students',
        {
          'exam_id': examId,
          'roll_no': roll,
          'name': name,
          'updated_at': now,
        },
        conflictAlgorithm: ConflictAlgorithm.replace,
      );
    }
    await batch.commit(noResult: true);
  }

  Future<void> clearStudents(String examId) async {
    final db = await _db;
    await db.delete('students', where: 'exam_id = ?', whereArgs: [examId]);
  }

  Future<int> getStudentCount(String examId) async {
    final db = await _db;
    return Sqflite.firstIntValue(
          await db.rawQuery(
            'SELECT COUNT(*) c FROM students WHERE exam_id = ?',
            [examId],
          ),
        ) ??
        0;
  }

  Future<List<Map<String, Object?>>> getAllStudents(String examId) async {
    final db = await _db;
    return db.query(
      'students',
      where: 'exam_id = ?',
      whereArgs: [examId],
      orderBy: 'roll_no ASC',
    );
  }

  /// Looks up the roster name for a bubbled roll number. Returns '' when absent.
  Future<String> findStudentName(String examId, String rollNo) async {
    final roll = _normaliseRoll(rollNo.trim());
    if (roll.isEmpty || roll == '000') return '';
    final db = await _db;
    final rows = await db.query(
      'students',
      where: 'exam_id = ? AND roll_no = ?',
      whereArgs: [examId, roll],
      limit: 1,
    );
    return rows.isEmpty ? '' : rows.first['name']! as String;
  }

  // ---------------- Answer Keys ----------------

  Future<Map<int, String>> getAnswerKey(String examId) async {
    final db = await _db;
    final rows = await db.query(
      'answer_keys',
      where: 'exam_id = ?',
      whereArgs: [examId],
      orderBy: 'question_number ASC',
    );
    return {
      for (final r in rows) r['question_number']! as int: r['correct_option']! as String,
    };
  }

  Future<void> saveAnswerKey(String examId, Map<int, String> key) async {
    final db = await _db;
    final now = DateTime.now().millisecondsSinceEpoch;

    await db.transaction((txn) async {
      await txn.delete('answer_keys', where: 'exam_id = ?', whereArgs: [examId]);
      final batch = txn.batch();
      for (final entry in key.entries) {
        batch.insert('answer_keys', {
          'exam_id': examId,
          'question_number': entry.key,
          'correct_option': entry.value,
          'updated_at': now,
        });
      }
      await batch.commit(noResult: true);

      await txn.insert('sync_queue', {
        'entity_type': 'answer_key',
        'entity_id': examId,
        'operation': 'upsert',
        'payload_json': jsonEncode({
          'exam_id': examId,
          'answers': key.map((k, v) => MapEntry('$k', v)),
          'updated_at': now,
        }),
        'created_at': now,
      });
    });
  }

  // ---------------- Scan Results ----------------

  Future<List<ScanResult>> getResultsForExam(String examId) async {
    final db = await _db;
    final rows = await db.query(
      'scan_results',
      where: 'exam_id = ?',
      whereArgs: [examId],
      orderBy: 'scanned_at DESC',
    );
    return rows.map(ScanResult.fromDb).toList();
  }

  Future<List<ScanAnswer>> getAnswersForScan(String scanId) async {
    final db = await _db;
    final rows = await db.query(
      'scan_answers',
      where: 'scan_id = ?',
      whereArgs: [scanId],
      orderBy: 'question_number ASC',
    );
    return rows.map(ScanAnswer.fromDb).toList();
  }

  Future<void> saveScanResult({
    required ScanResult result,
    required List<ScanAnswer> answers,
    bool enqueueSync = true,
  }) async {
    final db = await _db;
    final now = DateTime.now().millisecondsSinceEpoch;

    await db.transaction((txn) async {
      await txn.insert(
        'scan_results',
        result.toDb(),
        conflictAlgorithm: ConflictAlgorithm.replace,
      );

      final batch = txn.batch();
      for (final a in answers) {
        batch.insert(
          'scan_answers',
          a.toDb(),
          conflictAlgorithm: ConflictAlgorithm.replace,
        );
      }
      await batch.commit(noResult: true);

      if (enqueueSync) {
        await txn.insert('sync_queue', {
          'entity_type': 'scan_result',
          'entity_id': result.id,
          'operation': 'upsert',
          'payload_json': jsonEncode({
            'result': result.toDb(),
            'answers': answers.map((a) => a.toDb()).toList(),
          }),
          'created_at': now,
        });
      }
    });
  }

  /// True when [scanId] already exists in the local table.
  Future<bool> hasScanResult(String scanId) async {
    final db = await _db;
    return Sqflite.firstIntValue(
          await db.rawQuery(
            'SELECT COUNT(*) c FROM scan_results WHERE id = ?',
            [scanId],
          ),
        ) ==
        1;
  }

  /// Inserts a scan that was pulled DOWN from the Google Sheet (scanned on
  /// another phone). Existing local rows always win, so a phone never has its
  /// own teacher-verified marks overwritten by a stale copy from the sheet.
  /// No outbox entry is written, which is what stops pulled rows from being
  /// pushed straight back up and bouncing between phones forever.
  Future<bool> upsertPulledScan(ScanResult result) async {
    if (await hasScanResult(result.id)) return false;
    final db = await _db;
    await db.insert(
      'scan_results',
      result.toDb(),
      conflictAlgorithm: ConflictAlgorithm.ignore,
    );
    return true;
  }

  /// Confirms all scanned sheets from a continuous batch session and queues
  /// them for Google Sheet sync in one atomic SQLite transaction.
  Future<void> confirmAndQueueBatch(List<String> scanIds) async {
    if (scanIds.isEmpty) return;
    final db = await _db;
    final now = DateTime.now().millisecondsSinceEpoch;

    await db.transaction((txn) async {
      for (final id in scanIds) {
        await txn.update(
          'scan_results',
          {'verified_by_teacher': 1, 'updated_at': now, 'sync_status': 'pending'},
          where: 'id = ?',
          whereArgs: [id],
        );

        final resRows = await txn.query(
          'scan_results',
          where: 'id = ?',
          whereArgs: [id],
          limit: 1,
        );
        if (resRows.isEmpty) continue;
        final ansRows = await txn.query(
          'scan_answers',
          where: 'scan_id = ?',
          whereArgs: [id],
          orderBy: 'question_number ASC',
        );

        await txn.insert('sync_queue', {
          'entity_type': 'scan_result',
          'entity_id': id,
          'operation': 'upsert',
          'payload_json': jsonEncode({
            'result': resRows.first,
            'answers': ansRows,
          }),
          'created_at': now,
        });
      }
    });
  }

  Future<ScanResult?> getScanResultById(String scanId) async {
    final db = await _db;
    final rows = await db.query(
      'scan_results',
      where: 'id = ?',
      whereArgs: [scanId],
      limit: 1,
    );
    if (rows.isEmpty) return null;
    return ScanResult.fromDb(rows.first);
  }

  Future<void> deleteScanResult(String scanId) async {
    final db = await _db;
    final now = DateTime.now().millisecondsSinceEpoch;
    await db.transaction((txn) async {
      await txn.delete('scan_results', where: 'id = ?', whereArgs: [scanId]);
      await txn.insert('sync_queue', {
        'entity_type': 'scan_result',
        'entity_id': scanId,
        'operation': 'delete',
        'payload_json': jsonEncode({'id': scanId}),
        'created_at': now,
      });
    });
  }

  // ---------------- Dashboard Stats ----------------

  Future<DashboardStats> getDashboardStats(String examId) async {
    final db = await _db;
    final resultAgg = await db.rawQuery('''
      SELECT
        COUNT(*) AS total,
        COALESCE(AVG(score), 0) AS avg_score,
        COALESCE(MAX(score), 0) AS max_score,
        SUM(CASE WHEN flagged_count > 0 AND verified_by_teacher = 0 THEN 1 ELSE 0 END) AS needs_review
      FROM scan_results
      WHERE exam_id = ?
    ''', [examId]);

    final pendingRow = await db.rawQuery('SELECT COUNT(*) AS cnt FROM sync_queue');
    final keyRow = await db.rawQuery(
      'SELECT COUNT(*) AS cnt FROM answer_keys WHERE exam_id = ?',
      [examId],
    );

    final agg = resultAgg.first;
    return DashboardStats(
      totalScanned: (agg['total'] as int?) ?? 0,
      averageScore: (agg['avg_score'] as num?)?.toDouble() ?? 0.0,
      highestScore: (agg['max_score'] as num?)?.toDouble() ?? 0.0,
      needsReviewCount: (agg['needs_review'] as int?) ?? 0,
      pendingSyncCount: (pendingRow.first['cnt'] as int?) ?? 0,
      answerKeyCount: (keyRow.first['cnt'] as int?) ?? 0,
    );
  }

  // ---------------- App Settings (Google Sheet URL) ----------------

  Future<SheetSyncSettings> getSheetSettings() async {
    final db = await _db;
    final rows = await db.query('app_settings');
    final map = {
      for (final r in rows) r['key']! as String: r['value']! as String,
    };
    return SheetSyncSettings(
      googleSheetUrl: map['google_sheet_url'] ?? '',
      autoSyncOnSave: (map['auto_sync_enabled'] ?? '1') == '1',
    );
  }

  Future<void> saveSheetSettings(SheetSyncSettings settings) async {
    final db = await _db;
    await db.transaction((txn) async {
      await txn.insert(
        'app_settings',
        {
          'key': 'google_sheet_url',
          'value': settings.googleSheetUrl.trim(),
        },
        conflictAlgorithm: ConflictAlgorithm.replace,
      );
      await txn.insert(
        'app_settings',
        {
          'key': 'auto_sync_enabled',
          'value': settings.autoSyncOnSave ? '1' : '0',
        },
        conflictAlgorithm: ConflictAlgorithm.replace,
      );
    });
  }

  // ---------------- Sync Queue Helpers ----------------

  Future<List<Map<String, Object?>>> getPendingOutbox({int limit = 25}) async {
    final db = await _db;
    return db.query('sync_queue', orderBy: 'created_at ASC', limit: limit);
  }

  Future<void> markOutboxItemSynced({
    required int queueId,
    required String entityType,
    required String entityId,
  }) async {
    final db = await _db;
    await db.transaction((txn) async {
      await txn.delete('sync_queue', where: 'id = ?', whereArgs: [queueId]);
      if (entityType == 'scan_result') {
        await txn.update(
          'scan_results',
          {'sync_status': 'synced', 'last_sync_error': null},
          where: 'id = ?',
          whereArgs: [entityId],
        );
      } else if (entityType == 'exam') {
        await txn.update(
          'exams',
          {'sync_status': 'synced'},
          where: 'id = ?',
          whereArgs: [entityId],
        );
      }
    });
  }

  Future<void> markOutboxItemFailed({
    required int queueId,
    required String entityType,
    required String entityId,
    required String error,
  }) async {
    final db = await _db;
    await db.transaction((txn) async {
      await txn.rawUpdate(
        'UPDATE sync_queue SET retry_count = retry_count + 1, last_error = ? WHERE id = ?',
        [error, queueId],
      );
      if (entityType == 'scan_result') {
        await txn.update(
          'scan_results',
          {'sync_status': 'failed', 'last_sync_error': error},
          where: 'id = ?',
          whereArgs: [entityId],
        );
      }
    });
  }
}
