import 'dart:convert';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:http/http.dart' as http;
import '../models/omr_models.dart';
import 'omr_repository.dart';

class SyncSummary {
  final int synced;
  final int failed;
  final int pulled;
  final String message;

  const SyncSummary({
    required this.synced,
    required this.failed,
    this.pulled = 0,
    required this.message,
  });
}

/// Offline-first 'Sync to Cloud' service backed by the SQLite `sync_queue` outbox.
/// Supports Google Apps Script Web App URLs (including 302 redirect handling).
class SyncService {
  SyncService(this._repo);

  final OmrRepository _repo;

  Future<SyncSummary> syncPending() async {
    final settings = await _repo.getSheetSettings();
    if (!settings.isConfigured) {
      return const SyncSummary(
        synced: 0,
        failed: 0,
        message: 'Google Sheet URL సెట్ కాలేదు. Settings ఐకాన్ నొక్కి URL పేస్ట్ చేయండి.',
      );
    }

    final conn = await Connectivity().checkConnectivity();
    if (conn.contains(ConnectivityResult.none)) {
      return const SyncSummary(
        synced: 0,
        failed: 0,
        message: 'ఇంటర్నెట్ లేదు. ఫలితాలు ఫోన్‌లో సురక్షితంగా సేవ్ అయ్యాయి.',
      );
    }

    // Declared before the early return below, so the "nothing to push" path
    // can still pull the other phones' sheets.
    final endpoint = Uri.parse(settings.googleSheetUrl.trim());

    final pending = await _repo.getPendingOutbox(limit: 50);
    if (pending.isEmpty) {
      // Nothing to push, but still pull so sheets scanned on other phones
      // show up here and in the printed class list.
      var pulled = 0;
      try {
        pulled = await _pullFromSheet(endpoint);
      } catch (_) {
        pulled = 0;
      }
      return SyncSummary(
        synced: 0,
        failed: 0,
        pulled: pulled,
        message: pulled > 0
            ? 'ఇతర మొబైల్స్ నుంచి $pulled షీట్(ల) వచ్చాయి!'
            : 'అన్ని ఫలితాలు ఇప్పటికే Sync అయ్యాయి!',
      );
    }

    int synced = 0;
    int failed = 0;

    for (final item in pending) {
      final queueId = item['id']! as int;
      final entityType = item['entity_type']! as String;
      final entityId = item['entity_id']! as String;
      final operation = item['operation']! as String;
      final payloadJson = item['payload_json']! as String;

      try {
        final body = jsonEncode({
          'entity_type': entityType,
          'entity_id': entityId,
          'operation': operation,
          'idempotency_key': '$entityType:$entityId:$queueId',
          'payload': jsonDecode(payloadJson),
        });

        // Google Apps Script executes doPost and typically returns HTTP 302 -> Location.
        http.Response response = await http
            .post(
              endpoint,
              headers: {'Content-Type': 'text/plain; charset=utf-8'},
              body: body,
            )
            .timeout(const Duration(seconds: 20));

        if (response.statusCode == 301 ||
            response.statusCode == 302 ||
            response.statusCode == 303) {
          final loc = response.headers['location'];
          if (loc != null && loc.isNotEmpty) {
            response = await http
                .get(Uri.parse(loc))
                .timeout(const Duration(seconds: 15));
          }
        }

        if (response.statusCode >= 200 && response.statusCode < 300) {
          await _repo.markOutboxItemSynced(
            queueId: queueId,
            entityType: entityType,
            entityId: entityId,
          );
          synced++;
        } else {
          await _repo.markOutboxItemFailed(
            queueId: queueId,
            entityType: entityType,
            entityId: entityId,
            error: 'HTTP ${response.statusCode}',
          );
          failed++;
        }
      } catch (e) {
        await _repo.markOutboxItemFailed(
          queueId: queueId,
          entityType: entityType,
          entityId: entityId,
          error: e.toString(),
        );
        failed++;
      }
    }

    // ----- pull: bring sheets scanned on OTHER phones into this phone -----
    //
    // Pushing alone is not enough for a class of 200 students scanned from
    // 4-5 phones: without a pull, phone A never sees phone B's sheets, so the
    // printed class list stays incomplete. The same Apps Script Web App serves
    // every stored row; we merge them into local SQLite keyed by Scan ID and
    // the dashboard, ranking, CSV and PDF pick them up automatically.
    int pulled = 0;
    String? pullError;
    if (failed == 0) {
      try {
        pulled = await _pullFromSheet(endpoint);
      } catch (e) {
        pullError = e.toString();
      }
    }

    final parts = <String>['Google Sheet కు $synced item(s) పంపబడ్డాయి'];
    if (pulled > 0) parts.add('ఇతర మొబైల్స్ నుంచి $pulled షీట్(ల) వచ్చాయి');
    if (failed > 0) parts.add('Failed: $failed');
    if (pullError != null) parts.add('Pull failed: $pullError');

    return SyncSummary(
      synced: synced,
      failed: failed,
      pulled: pulled,
      message: parts.join(' • '),
    );
  }

  /// Downloads every row the teacher's spreadsheet holds and merges the ones
  /// this phone has not seen yet. Returns how many were added.
  Future<int> _pullFromSheet(Uri endpoint) async {
    http.Response response = await http
        .get(endpoint.replace(queryParameters: {'action': 'pull'}))
        .timeout(const Duration(seconds: 25));

    // Apps Script answers a GET with a 30x redirect; follow it explicitly.
    if (response.statusCode >= 300 && response.statusCode < 400) {
      final loc = response.headers['location'];
      if (loc != null && loc.isNotEmpty) {
        response = await http
            .get(Uri.parse(loc))
            .timeout(const Duration(seconds: 20));
      }
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw 'HTTP ${response.statusCode}';
    }

    final body = jsonDecode(response.body) as Map<String, dynamic>;
    final rows = (body['rows'] as List? ?? const []).cast<Map<String, dynamic>>();
    if (rows.isEmpty) return 0;

    final exam = await _repo.getOrCreateDefaultExam();
    var added = 0;
    for (final row in rows) {
      final scan = ScanResult.fromSync(row, fallbackExamId: exam.id);
      if (scan.id.isEmpty) continue;
      if (await _repo.upsertPulledScan(scan)) added++;
    }
    return added;
  }
}
