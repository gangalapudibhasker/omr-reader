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
