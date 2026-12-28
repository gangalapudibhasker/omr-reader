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
class SyncService {
  SyncService(this._repo, {String? endpointUrl})
      : _endpointUrl = endpointUrl ?? _defaultEndpoint;

  /// Replace with your production backend endpoint (e.g., Supabase / Firebase / REST API).
  static const String _defaultEndpoint = 'https://api.example.com/v1/omr/sync';

  final OmrRepository _repo;
  final String _endpointUrl;

  Future<SyncSummary> syncPending() async {
    final conn = await Connectivity().checkConnectivity();
    if (conn.contains(ConnectivityResult.none)) {
      return const SyncSummary(
        synced: 0,
        failed: 0,
        message: 'No internet connection. Results remain safely stored offline.',
      );
    }

    final pending = await _repo.getPendingOutbox(limit: 25);
    if (pending.isEmpty) {
      return const SyncSummary(
        synced: 0,
        failed: 0,
        message: 'Everything is already synced.',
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
        final response = await http
            .post(
              Uri.parse(_endpointUrl),
              headers: {
                'Content-Type': 'application/json',
                // Idempotency header prevents duplicate writes on retry.
                'X-Idempotency-Key': '$entityType:$entityId:$queueId',
              },
              body: jsonEncode({
                'entity_type': entityType,
                'entity_id': entityId,
                'operation': operation,
                'payload': jsonDecode(payloadJson),
              }),
            )
            .timeout(const Duration(seconds: 12));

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
          ? 'Synced $synced item(s) to cloud.'
          : 'Synced $synced, failed $failed (will retry next time).',
    );
  }
}
