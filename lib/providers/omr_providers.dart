import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../data/database_helper.dart';
import '../data/omr_repository.dart';
import '../data/sync_service.dart';
import '../models/omr_models.dart';

final databaseHelperProvider = Provider<DatabaseHelper>(
  (_) => DatabaseHelper.instance,
);

final omrRepositoryProvider = Provider<OmrRepository>(
  (ref) => OmrRepository(ref.watch(databaseHelperProvider)),
);

final syncServiceProvider = Provider<SyncService>(
  (ref) => SyncService(ref.watch(omrRepositoryProvider)),
);

final activeExamProvider = FutureProvider<Exam>(
  (ref) => ref.watch(omrRepositoryProvider).getOrCreateDefaultExam(),
);

final answerKeyProvider = FutureProvider.family<Map<int, String>, String>(
  (ref, examId) => ref.watch(omrRepositoryProvider).getAnswerKey(examId),
);

final scanResultsProvider = FutureProvider.family<List<ScanResult>, String>(
  (ref, examId) => ref.watch(omrRepositoryProvider).getResultsForExam(examId),
);

final dashboardStatsProvider = FutureProvider.family<DashboardStats, String>(
  (ref, examId) => ref.watch(omrRepositoryProvider).getDashboardStats(examId),
);

final sheetSettingsProvider = FutureProvider<SheetSyncSettings>(
  (ref) => ref.watch(omrRepositoryProvider).getSheetSettings(),
);
