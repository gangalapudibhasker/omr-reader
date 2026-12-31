import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/omr_sheet_template.dart';
import '../core/theme.dart';
import '../models/omr_models.dart';
import '../providers/omr_providers.dart';

/// Screen 3: Verification & Manual Correction (100 MCQs)
class VerificationScreen extends ConsumerStatefulWidget {
  const VerificationScreen({
    super.key,
    required this.exam,
    required this.initialAnswers,
    this.existingResult,
    this.newScanId,
    this.warpedImagePath,
    this.detectedRollNo,
    this.rollNeedsReview = false,
    this.detectedStudentName,
    this.nameCropImagePath,
  });

  final Exam exam;
  final List<ScanAnswer> initialAnswers;
  final ScanResult? existingResult;
  final String? newScanId;
  final String? warpedImagePath;
  final String? detectedRollNo;
  final bool rollNeedsReview;
  final String? detectedStudentName;
  final String? nameCropImagePath;

  @override
  ConsumerState<VerificationScreen> createState() => _VerificationScreenState();
}

class _VerificationScreenState extends ConsumerState<VerificationScreen> {
  late List<ScanAnswer> _answers;
  late TextEditingController _rollCtrl;
  late TextEditingController _nameCtrl;
  bool _showOnlyFlagged = false;
  bool _saving = false;
  Map<int, String> _answerKey = {};

  /// Where the name currently shown came from, so the UI can say so and so we
  /// never overwrite a name the teacher typed by hand.
  String? _lastAutoName;
  bool _autoNameAllowed = true;

  @override
  void initState() {
    super.initState();
    _answers = List<ScanAnswer>.from(widget.initialAnswers);
    _rollCtrl = TextEditingController(
      text: widget.existingResult?.studentRollNo ?? widget.detectedRollNo ?? '',
    );
    _nameCtrl = TextEditingController(
      text: widget.existingResult?.studentName ?? widget.detectedStudentName ?? '',
    );
    _lastAutoName = _nameCtrl.text;
    _nameSource = (_nameCtrl.text.isNotEmpty) ? NameSource.ocr : null;

    // Typing by hand disables auto-fill; changing the roll number re-applies it.
    _nameCtrl.addListener(_onNameEdited);
    _rollCtrl.addListener(_onRollEdited);
    _loadKey();
    _applyRosterName();
  }

  void _onNameEdited() {
    if (_nameCtrl.text != _lastAutoName) _autoNameAllowed = false;
  }

  void _onRollEdited() => _applyRosterName();

  /// Fills the name from the typed student list (Roll No -> Name).
  ///
  /// The bubbled roll number is read reliably, so a roster entry is the only
  /// source that is right every single time; on-device handwriting OCR is a
  /// fallback for when the teacher has not entered that roll number. A name
  /// already prefilled from OCR is replaced by the roster name, but anything
  /// the teacher typed manually is left untouched.
  Future<void> _applyRosterName() async {
    final roll = _rollCtrl.text.trim();
    if (roll.isEmpty) return;
    final rosterName = await ref
        .read(omrRepositoryProvider)
        .findStudentName(widget.exam.id, roll);
    if (!mounted) return;
    if (rosterName.isEmpty) return;
    if (!_autoNameAllowed) return;

    _lastAutoName = rosterName;
    _nameCtrl.value = TextEditingValue(
      text: rosterName,
      selection: TextSelection.collapsed(offset: rosterName.length),
    );
    setState(() => _nameSource = NameSource.roster);
  }

  NameSource? _nameSource;

  /// Carried through to the saved row so a merged multi-phone sheet shows which
  /// phone scanned this answer sheet.
  static final String _deviceLabel =
      '${Platform.operatingSystem} ${Platform.operatingSystemVersion.split(' ').first}';

  String get _nameHint {
    if (_nameCtrl.text.trim().isEmpty) {
      return 'Name is empty — type it or add this roll number to the student list.';
    }
    switch (_nameSource) {
      case NameSource.roster:
        return '✓ From student list (roll no matched).';
      case NameSource.ocr:
        return 'Read from handwriting — please check the spelling.';
      case null:
        return 'Name typed manually.';
    }
  }

  Future<void> _loadKey() async {
    final key = await ref.read(omrRepositoryProvider).getAnswerKey(widget.exam.id);
    if (mounted) setState(() => _answerKey = key);
  }

  @override
  void dispose() {
    _rollCtrl.dispose();
    _nameCtrl.dispose();
    super.dispose();
  }

  void _selectOption(int qIndex, String option) {
    final current = _answers[qIndex];
    setState(() {
      if (current.finalOption == option) {
        _answers[qIndex] = current.copyWith(
          clearFinalOption: true,
          isOverridden: true,
        );
      } else {
        _answers[qIndex] = current.copyWith(
          finalOption: option,
          isOverridden: true,
        );
      }
    });
  }

  Future<void> _save() async {
    final roll = _rollCtrl.text.trim();
    if (roll.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please enter Student Roll Number.')),
      );
      return;
    }

    setState(() => _saving = true);
    try {
      final breakdown = ScoreBreakdown.calculate(
        answers: _answers,
        answerKey: _answerKey,
        marksCorrect: widget.exam.marksCorrect,
        marksWrong: widget.exam.marksWrong,
      );
      final now = DateTime.now().millisecondsSinceEpoch;
      final scanId = widget.existingResult?.id ?? widget.newScanId!;

      final result = ScanResult(
        id: scanId,
        examId: widget.exam.id,
        studentRollNo: roll,
        studentName: _nameCtrl.text.trim().isEmpty ? null : _nameCtrl.text.trim(),
        totalCorrect: breakdown.correct,
        totalWrong: breakdown.wrong,
        totalBlank: breakdown.blank,
        totalMultiple: breakdown.multiple,
        score: breakdown.score,
        flaggedCount: breakdown.flaggedCount,
        warpedImagePath: widget.warpedImagePath,
        nameCropImagePath: widget.nameCropImagePath ?? widget.existingResult?.nameCropImagePath,
        deviceLabel:
            widget.existingResult?.deviceLabel ?? _deviceLabel,
        verifiedByTeacher: true,
        scannedAt: widget.existingResult?.scannedAt ?? now,
        updatedAt: now,
        syncStatus: 'pending',
      );

      await ref.read(omrRepositoryProvider).saveScanResult(
            result: result,
            answers: _answers,
          );

      // Fire-and-forget auto-sync to Google Sheet when configured & enabled.
      final settings = await ref.read(omrRepositoryProvider).getSheetSettings();
      if (settings.isConfigured && settings.autoSyncOnSave) {
        // Do not block offline save UX on network latency.
        ref.read(syncServiceProvider).syncPending();
      }

      if (!mounted) return;
      Navigator.of(context).pop(true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final breakdown = ScoreBreakdown.calculate(
      answers: _answers,
      answerKey: _answerKey,
      marksCorrect: widget.exam.marksCorrect,
      marksWrong: widget.exam.marksWrong,
    );

    final visibleIndices = <int>[
      for (int i = 0; i < _answers.length; i++)
        if (!_showOnlyFlagged || _answers[i].needsAttention) i,
    ];

    return Scaffold(
      appBar: AppBar(
        title: const Text('Verify Answers'),
        actions: [
          if (widget.warpedImagePath != null &&
              File(widget.warpedImagePath!).existsSync())
            IconButton(
              tooltip: 'Preview cropped sheet',
              icon: const Icon(Icons.image_outlined),
              onPressed: () => showDialog<void>(
                context: context,
                builder: (_) => Dialog(
                  child: InteractiveViewer(
                    child: Image.file(File(widget.warpedImagePath!)),
                  ),
                ),
              ),
            ),
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Rescan'),
          ),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
          child: FilledButton.icon(
            onPressed: _saving ? null : _save,
            icon: _saving
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: Colors.white,
                    ),
                  )
                : const Icon(Icons.check_circle_outline),
            label: Text(
              'Save Result (Score: ${breakdown.score.toStringAsFixed(2)})',
            ),
          ),
        ),
      ),
      body: Column(
        children: [
          // Student details + live score summary
          Container(
            color: Colors.white,
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
            child: Column(
              children: [
                if (widget.nameCropImagePath != null &&
                    File(widget.nameCropImagePath!).existsSync()) ...[
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF8FAFC),
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: const Color(0xFFCBD5E1)),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Handwritten Name Strip (verify spelling below):',
                          style: TextStyle(fontSize: 10, color: Colors.black54),
                        ),
                        const SizedBox(height: 3),
                        SizedBox(
                          height: 34,
                          width: double.infinity,
                          child: Image.file(
                            File(widget.nameCropImagePath!),
                            fit: BoxFit.contain,
                            alignment: Alignment.centerLeft,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 8),
                ],
                Row(
                  children: [
                    SizedBox(
                      width: 110,
                      child: TextField(
                        controller: _rollCtrl,
                        decoration: InputDecoration(
                          labelText: 'Roll No. *',
                          isDense: true,
                          border: const OutlineInputBorder(),
                          helperText: widget.rollNeedsReview ? 'Verify bubbles' : null,
                          helperStyle: const TextStyle(
                            color: AppTheme.warningAmber,
                            fontSize: 10,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextField(
                        controller: _nameCtrl,
                        decoration: InputDecoration(
                          labelText: 'Student Name',
                          isDense: true,
                          border: const OutlineInputBorder(),
                          // Tell the teacher where the name came from, so an
                          // auto-filled name is trusted and a wrong one is caught.
                          suffixIcon: _nameCtrl.text.trim().isEmpty
                              ? const Icon(Icons.person_search_outlined,
                                  size: 18, color: Colors.black38)
                              : Icon(
                                  _nameSource == NameSource.roster
                                      ? Icons.verified_outlined
                                      : Icons.edit_note_outlined,
                                  size: 18,
                                  color: _nameSource == NameSource.roster
                                      ? AppTheme.successGreen
                                      : AppTheme.warningAmber,
                                ),
                        ),
                        onChanged: (_) => setState(() {}),
                      ),
                    ),
                  ],
                ),
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: Text(
                      _nameHint,
                      style: TextStyle(
                        fontSize: 10,
                        color: _nameCtrl.text.trim().isEmpty
                            ? AppTheme.dangerRed
                            : _nameSource == NameSource.roster
                                ? AppTheme.successGreen
                                : Colors.black54,
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 10),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    _MiniPill('Score ${breakdown.score.toStringAsFixed(1)}', AppTheme.primary),
                    _MiniPill('✓ ${breakdown.correct}', AppTheme.successGreen),
                    _MiniPill('✗ ${breakdown.wrong}', AppTheme.dangerRed),
                    _MiniPill('Flag ${breakdown.flaggedCount}', AppTheme.warningAmber),
                  ],
                ),
                const SizedBox(height: 6),
                Align(
                  alignment: Alignment.centerLeft,
                  child: FilterChip(
                    label: Text(
                      'Show flagged only (${breakdown.flaggedCount})',
                    ),
                    selected: _showOnlyFlagged,
                    onSelected: (v) => setState(() => _showOnlyFlagged = v),
                  ),
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          // 100-question manual override list
          Expanded(
            child: visibleIndices.isEmpty
                ? const Center(
                    child: Text('No flagged bubbles! Tap chip above to view all 100.'),
                  )
                : ListView.builder(
                    padding: const EdgeInsets.all(12),
                    itemCount: visibleIndices.length,
                    itemBuilder: (_, idx) {
                      final qIndex = visibleIndices[idx];
                      final ans = _answers[qIndex];
                      final keyOpt = _answerKey[ans.questionNumber];
                      final isCorrect =
                          ans.finalOption != null && ans.finalOption == keyOpt;
                      final flagged = ans.needsAttention;

                      return Container(
                        margin: const EdgeInsets.only(bottom: 6),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 6,
                        ),
                        decoration: BoxDecoration(
                          color: flagged
                              ? AppTheme.warningAmber.withValues(alpha: 0.12)
                              : Colors.white,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(
                            color: flagged
                                ? AppTheme.warningAmber
                                : const Color(0xFFE2E8F0),
                          ),
                        ),
                        child: Row(
                          children: [
                            SizedBox(
                              width: 44,
                              child: Text(
                                'Q${ans.questionNumber}',
                                style: const TextStyle(fontWeight: FontWeight.w700),
                              ),
                            ),
                            ...OmrSheetTemplate.options.map((opt) {
                              final selected = ans.finalOption == opt;
                              return Padding(
                                padding: const EdgeInsets.only(right: 6),
                                child: InkWell(
                                  borderRadius: BorderRadius.circular(20),
                                  onTap: () => _selectOption(qIndex, opt),
                                  child: CircleAvatar(
                                    radius: 15,
                                    backgroundColor: selected
                                        ? (keyOpt == null
                                            ? AppTheme.primary
                                            : (isCorrect
                                                ? AppTheme.successGreen
                                                : AppTheme.dangerRed))
                                        : const Color(0xFFF1F5F9),
                                    child: Text(
                                      opt,
                                      style: TextStyle(
                                        fontSize: 12,
                                        fontWeight: FontWeight.w700,
                                        color: selected
                                            ? Colors.white
                                            : Colors.black87,
                                      ),
                                    ),
                                  ),
                                ),
                              );
                            }),
                            const Spacer(),
                            if (keyOpt != null)
                              Text(
                                'Key: $keyOpt',
                                style: const TextStyle(
                                  fontSize: 11,
                                  color: Colors.black54,
                                ),
                              ),
                          ],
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

class _MiniPill extends StatelessWidget {
  const _MiniPill(this.text, this.color);
  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(16),
      ),
      child: Text(
        text,
        style: TextStyle(
          color: color,
          fontSize: 12,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}
