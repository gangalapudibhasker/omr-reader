import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/omr_sheet_template.dart';
import '../core/theme.dart';
import '../models/omr_models.dart';
import '../data/omr_repository.dart';
import '../providers/omr_providers.dart';
import 'scanner_screen.dart';

/// Screen 4: Answer Key Setup (100 MCQs + Marking Scheme + Scan Master Key)
class AnswerKeyScreen extends ConsumerStatefulWidget {
  const AnswerKeyScreen({super.key, required this.exam});

  final Exam exam;

  @override
  ConsumerState<AnswerKeyScreen> createState() => _AnswerKeyScreenState();
}

class _AnswerKeyScreenState extends ConsumerState<AnswerKeyScreen> {
  late TextEditingController _titleCtrl;
  late TextEditingController _marksRightCtrl;
  late TextEditingController _marksWrongCtrl;
  Map<int, String> _key = {};
  bool _loading = true;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _titleCtrl = TextEditingController(text: widget.exam.title);
    _marksRightCtrl = TextEditingController(text: widget.exam.marksCorrect.toString());
    _marksWrongCtrl = TextEditingController(text: widget.exam.marksWrong.toString());
    _loadExisting();
  }

  Future<void> _loadExisting() async {
    final existing =
        await ref.read(omrRepositoryProvider).getAnswerKey(widget.exam.id);
    if (!mounted) return;
    setState(() {
      _key = Map<int, String>.from(existing);
      _loading = false;
    });
  }

  Future<void> _scanMasterKey() async {
    final scanned = await Navigator.of(context).push<Map<int, String>>(
      MaterialPageRoute(
        builder: (_) => ScannerScreen(
          exam: widget.exam,
          purpose: ScanPurpose.masterKey,
        ),
      ),
    );
    if (scanned != null && mounted) {
      setState(() => _key = {..._key, ...scanned});
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Loaded ${scanned.length} answers from master sheet.'),
        ),
      );
    }
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      final repo = ref.read(omrRepositoryProvider);
      final updatedExam = widget.exam.copyWith(
        title: _titleCtrl.text.trim().isEmpty
            ? widget.exam.title
            : _titleCtrl.text.trim(),
        marksCorrect: double.tryParse(_marksRightCtrl.text) ?? 1.0,
        marksWrong: double.tryParse(_marksWrongCtrl.text) ?? 0.0,
      );
      await repo.saveExam(updatedExam);
      await repo.saveAnswerKey(updatedExam.id, _key);

      if (!mounted) return;
      Navigator.of(context).pop(true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _marksRightCtrl.dispose();
    _marksWrongCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Answer Key Setup'),
        actions: [
          IconButton(
            tooltip: 'Student list (Roll No -> Name)',
            icon: const Icon(Icons.group_outlined),
            onPressed: _openRosterEditor,
          ),
          IconButton(
            tooltip: 'Scan filled Master Key sheet',
            icon: const Icon(Icons.document_scanner_outlined),
            onPressed: _scanMasterKey,
          ),
        ],
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
          child: FilledButton.icon(
            onPressed: _saving ? null : _save,
            icon: const Icon(Icons.save_outlined),
            label: Text('Save Key (${_key.length}/100 set)'),
          ),
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : Column(
              children: [
                Container(
                  color: Colors.white,
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    children: [
                      TextField(
                        controller: _titleCtrl,
                        decoration: const InputDecoration(
                          labelText: 'Exam Title',
                          isDense: true,
                          border: OutlineInputBorder(),
                        ),
                      ),
                      const SizedBox(height: 10),
                      Row(
                        children: [
                          Expanded(
                            child: TextField(
                              controller: _marksRightCtrl,
                              keyboardType: const TextInputType.numberWithOptions(
                                decimal: true,
                              ),
                              decoration: const InputDecoration(
                                labelText: 'Marks (Correct)',
                                isDense: true,
                                border: OutlineInputBorder(),
                              ),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: TextField(
                              controller: _marksWrongCtrl,
                              keyboardType: const TextInputType.numberWithOptions(
                                decimal: true,
                                signed: true,
                              ),
                              decoration: const InputDecoration(
                                labelText: 'Marks (Wrong)',
                                isDense: true,
                                border: OutlineInputBorder(),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                const Divider(height: 1),
                Expanded(
                  child: ListView.builder(
                    padding: const EdgeInsets.all(12),
                    itemCount: OmrSheetTemplate.totalQuestions,
                    itemBuilder: (_, idx) {
                      final qNum = idx + 1;
                      final selected = _key[qNum];
                      return Container(
                        margin: const EdgeInsets.only(bottom: 6),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 6,
                        ),
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: const Color(0xFFE2E8F0)),
                        ),
                        child: Row(
                          children: [
                            SizedBox(
                              width: 48,
                              child: Text(
                                'Q${qNum.toString().padLeft(2, '0')}',
                                style: const TextStyle(fontWeight: FontWeight.w700),
                              ),
                            ),
                            ...OmrSheetTemplate.options.map((opt) {
                              final isActive = selected == opt;
                              return Padding(
                                padding: const EdgeInsets.only(right: 10),
                                child: InkWell(
                                  borderRadius: BorderRadius.circular(20),
                                  onTap: () => setState(() {
                                    if (isActive) {
                                      _key.remove(qNum);
                                    } else {
                                      _key[qNum] = opt;
                                    }
                                  }),
                                  child: CircleAvatar(
                                    radius: 16,
                                    backgroundColor: isActive
                                        ? AppTheme.primary
                                        : const Color(0xFFF1F5F9),
                                    child: Text(
                                      opt,
                                      style: TextStyle(
                                        fontSize: 13,
                                        fontWeight: FontWeight.w700,
                                        color: isActive
                                            ? Colors.white
                                            : Colors.black87,
                                      ),
                                    ),
                                  ),
                                ),
                              );
                            }),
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
  // ---------------------------------------------------------------------------
  // Student roster (Roll No -> Name)
  //
  // This is what makes the student name print correctly every time. The roll
  // number bubbled on the sheet is read reliably; matching it against a list
  // the teacher types once is far more dependable than handwriting OCR, which
  // stays as a fallback for roll numbers not in the list.
  // ---------------------------------------------------------------------------

  Future<void> _openRosterEditor() async {
    final repo = ref.read(omrRepositoryProvider);
    final existing = await repo.getAllStudents(widget.exam.id);
    final controller = TextEditingController(
      text: existing.map((r) => '${r['roll_no']}, ${r['name']}').join('\n'),
    );
    var parsed = <(String, String)>[];
    var invalid = 0;

    void recount() {
      parsed = OmrRepository.parseRosterText(controller.text);
      invalid = RegExp(r'^\s*\d{1,3}\s*$', multiLine: true)
          .allMatches(controller.text)
          .length;
    }

    recount();

    if (!mounted) return;
    final saved = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: const Text('Student List'),
          content: SizedBox(
            width: 420,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'One student per line: ROLL NO, NAME\n'
                  '7, G. Dakshayani\n'
                  '42 - P. Ramesh\n'
                  'Roll numbers are 3 digits: 7 is saved as 007.',
                  style: TextStyle(fontSize: 12, color: Colors.black54),
                ),
                const SizedBox(height: 8),
                Text(
                  '${parsed.length} students • $invalid line(s) missing a name',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: parsed.isEmpty ? Colors.red : Colors.green,
                  ),
                ),
                const SizedBox(height: 6),
                TextField(
                  controller: controller,
                  maxLines: 12,
                  autofocus: existing.isEmpty,
                  keyboardType: TextInputType.multiline,
                  onChanged: (_) => setDialogState(recount),
                  style: const TextStyle(fontSize: 13, height: 1.35),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('Cancel'),
            ),
            TextButton(
              onPressed: () async {
                await repo.clearStudents(widget.exam.id);
                setDialogState(() {
                  controller.clear();
                  parsed = [];
                });
              },
              child: const Text('Clear list'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: Text('Save (${parsed.length})'),
            ),
          ],
        ),
      ),
    );

    if (saved != true) return;
    await repo.saveStudents(widget.exam.id, parsed);
    final count = await repo.getStudentCount(widget.exam.id);
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          parsed.isEmpty
              ? 'Student list cleared. Names will fall back to handwriting OCR.'
              : 'Saved $count students. Names are now filled automatically from the roll number.',
        ),
      ),
    );
  }
}
