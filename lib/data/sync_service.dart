import 'dart:convert';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:http/http.dart' as http;
import 'omr_repository.dart';

class SyncSummary {
  final int synced;
  final int failed;
  final String message;

  const SyncSummary({
    required this.synced,
    required this.failed,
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

    final pending = await _repo.getPendingOutbox(limit: 50);
    if (pending.isEmpty) {
      return const SyncSummary(
        synced: 0,
        failed: 0,
        message: 'అన్ని ఫలితాలు ఇప్పటికే Google Sheet లో Sync అయ్యాయి!',
      );
    }

    final endpoint = Uri.parse(settings.googleSheetUrl.trim());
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

    return SyncSummary(
      synced: synced,
      failed: failed,
      message: failed == 0
          ? 'Google Sheet కు $synced item(s) విజయవంతంగా Sync అయ్యాయి!'
          : 'Synced: $synced, Failed: $failed (మళ్లీ Sync ప్రయత్నించండి).',
    );
  }
}
