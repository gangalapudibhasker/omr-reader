import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/theme.dart';
import '../models/omr_models.dart';
import '../providers/omr_providers.dart';
import 'verification_screen.dart';

/// Bulk review screen shown after scanning 100-150 sheets continuously.
/// Displays every sheet's handwritten name strip, Roll No., Score, and flags.
/// One tap on "Save All & Sync" confirms the entire batch at once.
class BatchReviewScreen extends ConsumerStatefulWidget {
  const BatchReviewScreen({
    super.key,
    required this.exam,
    required this.initialResults,
  });

  final Exam exam;
  final List<ScanResult> initialResults;

  @override
  ConsumerState<BatchReviewScreen> createState() => _BatchReviewScreenState();
}

class _BatchReviewScreenState extends ConsumerState<BatchReviewScreen> {
  late List<ScanResult> _results;
  bool _onlyNeedsCheck = false;
  bool _savingAll = false;

  @override
  void initState() {
    super.initState();
    _results = List<ScanResult>.from(widget.initialResults);
  }

  bool _needsCheck(ScanResult r) {
    final rollBad = r.studentRollNo.isEmpty ||
        r.studentRollNo.contains('?') ||
        r.studentRollNo.startsWith('PENDING-');
    final nameEmpty = (r.studentName ?? '').trim().isEmpty;
    return rollBad || nameEmpty || r.flaggedCount > 0;
  }

  Future<void> _editResult(int index) async {
    final target = _results[index];
    final answers =
        await ref.read(omrRepositoryProvider).getAnswersForScan(target.id);
    if (!mounted) return;
    final updated = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => VerificationScreen(
          exam: widget.exam,
          existingResult: target,
          initialAnswers: answers,
          warpedImagePath: target.warpedImagePath,
          nameCropImagePath: target.nameCropImagePath,
          rollNeedsReview: target.studentRollNo.contains('?') ||
              target.studentRollNo.startsWith('PENDING-'),
        ),
      ),
    );
    if (updated == true) {
      final refreshed =
          await ref.read(omrRepositoryProvider).getScanResultById(target.id);
      if (refreshed != null && mounted) {
        setState(() => _results[index] = refreshed);
      }
    }
  }

  Future<void> _deleteResult(int index) async {
    final target = _results[index];
    await ref.read(omrRepositoryProvider).deleteScanResult(target.id);
    if (!mounted) return;
    setState(() => _results.removeAt(index));
  }

  Future<void> _confirmAndSaveAll() async {
    if (_results.isEmpty) {
      Navigator.of(context).pop(false);
      return;
    }

    setState(() => _savingAll = true);
    try {
      final repo = ref.read(omrRepositoryProvider);
      await repo.confirmAndQueueBatch(_results.map((r) => r.id).toList());

      final settings = await repo.getSheetSettings();
      if (settings.isConfigured && settings.autoSyncOnSave) {
        // Trigger background sync to Google Sheet without blocking return to Dashboard.
        ref.read(syncServiceProvider).syncPending();
      }

      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            '${_results.length} OMR sheets saved!${settings.isConfigured ? ' Google Sheet sync started.' : ''}',
          ),
        ),
      );
      Navigator.of(context).pop(true);
    } finally {
      if (mounted) setState(() => _savingAll = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final checkCount = _results.where(_needsCheck).length;
    final visibleIndices = <int>[
      for (int i = 0; i < _results.length; i++)
        if (!_onlyNeedsCheck || _needsCheck(_results[i])) i,
    ];

    return Scaffold(
      appBar: AppBar(
        title: Text('Batch Review (${_results.length} sheets)'),
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
          child: FilledButton.icon(
            style: FilledButton.styleFrom(
              backgroundColor: AppTheme.successGreen,
              padding: const EdgeInsets.symmetric(vertical: 14),
            ),
            onPressed: _savingAll ? null : _confirmAndSaveAll,
            icon: _savingAll
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: Colors.white,
                    ),
                  )
                : const Icon(Icons.done_all_rounded),
            label: Text(
              'Save All (${_results.length}) & Sync',
              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
            ),
          ),
        ),
      ),
      body: Column(
        children: [
          Container(
            color: Colors.white,
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
            child: Row(
              children: [
                FilterChip(
                  label: Text('Needs check ($checkCount)'),
                  selected: _onlyNeedsCheck,
                  onSelected: (v) => setState(() => _onlyNeedsCheck = v),
                ),
                const Spacer(),
                Text(
                  'Tap any sheet to edit',
                  style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: visibleIndices.isEmpty
                ? const Center(
                    child: Text('All sheets look good! Tap "Save All & Sync" below.'),
                  )
                : ListView.builder(
                    padding: const EdgeInsets.all(12),
                    itemCount: visibleIndices.length,
                    itemBuilder: (_, idx) {
                      final rIdx = visibleIndices[idx];
                      final r = _results[rIdx];
                      final flagged = _needsCheck(r);
                      final hasCrop = r.nameCropImagePath != null &&
                          File(r.nameCropImagePath!).existsSync();

                      return Card(
                        margin: const EdgeInsets.only(bottom: 10),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(12),
                          side: BorderSide(
                            color: flagged
                                ? AppTheme.warningAmber
                                : const Color(0xFFE2E8F0),
                            width: flagged ? 1.4 : 1,
                          ),
                        ),
                        child: InkWell(
                          borderRadius: BorderRadius.circular(12),
                          onTap: () => _editResult(rIdx),
                          child: Padding(
                            padding: const EdgeInsets.all(10),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    CircleAvatar(
                                      radius: 19,
                                      backgroundColor: flagged
                                          ? AppTheme.warningAmber
                                              .withValues(alpha: 0.16)
                                          : AppTheme.primary
                                              .withValues(alpha: 0.12),
                                      child: Text(
                                        r.score.toStringAsFixed(0),
                                        style: TextStyle(
                                          fontWeight: FontWeight.w800,
                                          fontSize: 13,
                                          color: flagged
                                              ? AppTheme.warningAmber
                                              : AppTheme.primary,
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 10),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            'Roll ${r.studentRollNo}  •  '
                                            '${(r.studentName ?? '').trim().isNotEmpty ? r.studentName!.trim() : '(Name blank - tap to type)'}',
                                            style: const TextStyle(
                                              fontWeight: FontWeight.w700,
                                              fontSize: 13.5,
                                            ),
                                            overflow: TextOverflow.ellipsis,
                                          ),
                                          Text(
                                            'Score: ${r.score.toStringAsFixed(1)}  •  ✓ ${r.totalCorrect}  ✗ ${r.totalWrong}'
                                            '${r.flaggedCount > 0 ? '  •  Flag: ${r.flaggedCount}' : ''}',
                                            style: const TextStyle(
                                              fontSize: 12,
                                              color: Colors.black54,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                    IconButton(
                                      tooltip: 'Delete scan',
                                      icon: const Icon(
                                        Icons.delete_outline,
                                        color: AppTheme.dangerRed,
                                        size: 20,
                                      ),
                                      onPressed: () => _deleteResult(rIdx),
                                    ),
                                  ],
                                ),
                                if (hasCrop) ...[
                                  const SizedBox(height: 6),
                                  Container(
                                    height: 28,
                                    width: double.infinity,
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 4,
                                      vertical: 2,
                                    ),
                                    decoration: BoxDecoration(
                                      color: const Color(0xFFF8FAFC),
                                      borderRadius: BorderRadius.circular(6),
                                      border: Border.all(
                                        color: const Color(0xFFE2E8F0),
                                      ),
                                    ),
                                    child: Image.file(
                                      File(r.nameCropImagePath!),
                                      fit: BoxFit.contain,
                                      alignment: Alignment.centerLeft,
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}
