import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import '../core/theme.dart';
import '../models/omr_models.dart';
import '../providers/omr_providers.dart';
import '../services/export_service.dart';
import '../services/sheet_pdf_generator.dart';
import 'answer_key_screen.dart';
import 'scanner_screen.dart';
import 'verification_screen.dart';

/// Screen 1: Teacher Dashboard
class DashboardScreen extends ConsumerStatefulWidget {
  const DashboardScreen({super.key});

  @override
  ConsumerState<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends ConsumerState<DashboardScreen> {
  bool _syncing = false;

  void _refresh(String examId) {
    ref.invalidate(dashboardStatsProvider(examId));
    ref.invalidate(scanResultsProvider(examId));
    ref.invalidate(answerKeyProvider(examId));
  }

  Future<void> _handleSync(String examId) async {
    setState(() => _syncing = true);
    try {
      final summary = await ref.read(syncServiceProvider).syncPending();
      if (!mounted) return;
      _refresh(examId);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(summary.message)),
      );
    } finally {
      if (mounted) setState(() => _syncing = false);
    }
  }

  Future<void> _openScanner(Exam exam) async {
    final key = await ref.read(omrRepositoryProvider).getAnswerKey(exam.id);
    if (!mounted) return;
    if (key.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Set up the Answer Key first before scanning sheets.'),
        ),
      );
      await _openAnswerKey(exam);
      return;
    }

    final saved = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => ScannerScreen(
          exam: exam,
          purpose: ScanPurpose.studentSheet,
        ),
      ),
    );
    if (saved == true) _refresh(exam.id);
  }

  Future<void> _openAnswerKey(Exam exam) async {
    final changed = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => AnswerKeyScreen(exam: exam)),
    );
    if (changed == true) {
      ref.invalidate(activeExamProvider);
      _refresh(exam.id);
    }
  }

  Future<void> _reopenResult(Exam exam, ScanResult result) async {
    final answers =
        await ref.read(omrRepositoryProvider).getAnswersForScan(result.id);
    if (!mounted) return;
    final updated = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => VerificationScreen(
          exam: exam,
          existingResult: result,
          initialAnswers: answers,
          warpedImagePath: result.warpedImagePath,
        ),
      ),
    );
    if (updated == true) _refresh(exam.id);
  }

  @override
  Widget build(BuildContext context) {
    final examAsync = ref.watch(activeExamProvider);

    return examAsync.when(
      loading: () => const Scaffold(
        body: Center(child: CircularProgressIndicator()),
      ),
      error: (err, _) => Scaffold(
        body: Center(child: Text('Failed to load database: $err')),
      ),
      data: (exam) {
        final statsAsync = ref.watch(dashboardStatsProvider(exam.id));
        final resultsAsync = ref.watch(scanResultsProvider(exam.id));

        return Scaffold(
          appBar: AppBar(
            title: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  exam.title,
                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 18),
                ),
                Text(
                  'Grade ${exam.grade} • ${exam.subject} • ${exam.totalQuestions} MCQs',
                  style: const TextStyle(fontSize: 12, color: Colors.black54),
                ),
              ],
            ),
            actions: [
              IconButton(
                tooltip: 'Print blank OMR sheet (A4 PDF)',
                icon: const Icon(Icons.print_outlined),
                onPressed: () => SheetPdfGenerator.shareBlankSheet(
                  examTitle: exam.title,
                ),
              ),
              IconButton(
                tooltip: 'Sync to Cloud',
                icon: _syncing
                    ? const SizedBox(
                        width: 20,
                        height: 20,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.cloud_upload_outlined),
                onPressed: _syncing ? null : () => _handleSync(exam.id),
              ),
            ],
          ),
          floatingActionButton: FloatingActionButton.extended(
            onPressed: () => _openScanner(exam),
            icon: const Icon(Icons.document_scanner_outlined),
            label: const Text('Scan Sheet'),
          ),
          body: RefreshIndicator(
            onRefresh: () async => _refresh(exam.id),
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                // Quick Stats Grid
                statsAsync.when(
                  loading: () => const LinearProgressIndicator(),
                  error: (e, _) => Text('Stats error: $e'),
                  data: (stats) => Column(
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: _StatCard(
                              label: 'Scanned Sheets',
                              value: '${stats.totalScanned}',
                              icon: Icons.assignment_turned_in_outlined,
                              color: AppTheme.primary,
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: _StatCard(
                              label: 'Average Score',
                              value: stats.averageScore.toStringAsFixed(1),
                              icon: Icons.bar_chart_rounded,
                              color: AppTheme.secondary,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),
                      Row(
                        children: [
                          Expanded(
                            child: _StatCard(
                              label: 'Answer Key',
                              value: '${stats.answerKeyCount}/100',
                              icon: Icons.key_outlined,
                              color: stats.answerKeyCount == 100
                                  ? AppTheme.successGreen
                                  : AppTheme.warningAmber,
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: _StatCard(
                              label: 'Pending Sync',
                              value: '${stats.pendingSyncCount}',
                              icon: Icons.cloud_queue_outlined,
                              color: stats.pendingSyncCount > 0
                                  ? AppTheme.warningAmber
                                  : Colors.blueGrey,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),

                // Quick Actions Row
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: () => _openAnswerKey(exam),
                        icon: const Icon(Icons.edit_note),
                        label: const Text('Answer Key'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: _syncing ? null : () => _handleSync(exam.id),
                        icon: const Icon(Icons.sync),
                        label: const Text('Sync Cloud'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),

                // Export Buttons
                resultsAsync.whenData((results) => Row(
                      children: [
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: results.isEmpty
                                ? null
                                : () => ExportService.exportAndShareCsv(
                                      exam: exam,
                                      results: results,
                                    ),
                            icon: const Icon(Icons.table_view_outlined),
                            label: const Text('Export CSV'),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: results.isEmpty
                                ? null
                                : () => ExportService.exportAndSharePdf(
                                      exam: exam,
                                      results: results,
                                    ),
                            icon: const Icon(Icons.picture_as_pdf_outlined),
                            label: const Text('Export PDF'),
                          ),
                        ),
                      ],
                    )).valueOrNull ??
                    const SizedBox.shrink(),

                const SizedBox(height: 22),
                const Text(
                  'Recent Scans',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 8),

                resultsAsync.when(
                  loading: () => const Center(child: CircularProgressIndicator()),
                  error: (e, _) => Text('Error loading results: $e'),
                  data: (results) {
                    if (results.isEmpty) {
                      return Card(
                        child: Padding(
                          padding: const EdgeInsets.all(24),
                          child: Column(
                            children: const [
                              Icon(Icons.inbox_outlined, size: 42, color: Colors.black38),
                              SizedBox(height: 8),
                              Text(
                                'No sheets scanned yet',
                                style: TextStyle(fontWeight: FontWeight.w600),
                              ),
                              SizedBox(height: 4),
                              Text(
                                'Set up the Answer Key, then tap Scan Sheet.',
                                style: TextStyle(color: Colors.black54, fontSize: 13),
                              ),
                            ],
                          ),
                        ),
                      );
                    }

                    final fmt = DateFormat('dd MMM, HH:mm');
                    return Column(
                      children: results.map((r) {
                        final hasFlag = r.flaggedCount > 0 && !r.verifiedByTeacher;
                        return Card(
                          margin: const EdgeInsets.only(bottom: 10),
                          child: ListTile(
                            onTap: () => _reopenResult(exam, r),
                            leading: CircleAvatar(
                              backgroundColor: hasFlag
                                  ? AppTheme.warningAmber.withValues(alpha: 0.16)
                                  : AppTheme.primary.withValues(alpha: 0.12),
                              child: Text(
                                r.score.toStringAsFixed(0),
                                style: TextStyle(
                                  fontWeight: FontWeight.w800,
                                  color: hasFlag
                                      ? AppTheme.warningAmber
                                      : AppTheme.primary,
                                ),
                              ),
                            ),
                            title: Text(
                              'Roll ${r.studentRollNo}'
                              '${r.studentName?.isNotEmpty == true ? ' • ${r.studentName}' : ''}',
                              style: const TextStyle(fontWeight: FontWeight.w600),
                            ),
                            subtitle: Text(
                              '✓ ${r.totalCorrect}  ✗ ${r.totalWrong}  – ${r.totalBlank} • '
                              '${fmt.format(DateTime.fromMillisecondsSinceEpoch(r.scannedAt))}',
                              style: const TextStyle(fontSize: 12),
                            ),
                            trailing: Icon(
                              r.syncStatus == 'synced'
                                  ? Icons.cloud_done_outlined
                                  : Icons.chevron_right,
                              color: r.syncStatus == 'synced'
                                  ? AppTheme.successGreen
                                  : Colors.black45,
                            ),
                          ),
                        );
                      }).toList(),
                    );
                  },
                ),
                const SizedBox(height: 80),
              ],
            ),
          ),
        );
      },
    );
  }
}

class _StatCard extends StatelessWidget {
  const _StatCard({
    required this.label,
    required this.value,
    required this.icon,
    required this.color,
  });

  final String label;
  final String value;
  final IconData icon;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: color.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Icon(icon, color: color, size: 22),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    value,
                    style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
                  ),
                  Text(
                    label,
                    style: const TextStyle(fontSize: 12, color: Colors.black54),
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
