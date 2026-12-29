import 'dart:io';
import 'package:csv/csv.dart';
import 'package:intl/intl.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:share_plus/share_plus.dart';
import '../models/omr_models.dart';

class ExportService {
  const ExportService._();

  static String _safeName(String title) =>
      title.replaceAll(RegExp(r'[^a-zA-Z0-9_-]+'), '_');

  /// Exports Excel-compatible CSV sorted by Highest Score with Dense Ranking
  /// (`1, 1, 2, 3...`) and Awards (`First Award`, `Second Award`, `Third Award`).
  static Future<void> exportAndShareCsv({
    required Exam exam,
    required List<ScanResult> results,
  }) async {
    final fmt = DateFormat('yyyy-MM-dd HH:mm');
    final ranked = DenseRanker.rankResults(results);

    final rows = <List<dynamic>>[
      [
        'Rank',
        'Award',
        'Roll No',
        'Student Name',
        'Correct',
        'Wrong',
        'Blank',
        'Multiple/Unclear',
        'Score',
        'Verified',
        'Scanned At',
      ],
      ...ranked.map((entry) {
        final r = entry.result;
        return [
          entry.rank,
          entry.award,
          r.studentRollNo,
          r.studentName ?? '',
          r.totalCorrect,
          r.totalWrong,
          r.totalBlank,
          r.totalMultiple,
          r.score.toStringAsFixed(2),
          r.verifiedByTeacher ? 'Yes' : 'No',
          fmt.format(DateTime.fromMillisecondsSinceEpoch(r.scannedAt)),
        ];
      }),
    ];

    final csvString = const ListToCsvConverter().convert(rows);
    final dir = await getTemporaryDirectory();
    final file = File('${dir.path}/${_safeName(exam.title)}_ranked_results.csv');
    // UTF-8 BOM ensures Excel opens Telugu/Unicode student names cleanly.
    await file.writeAsString('\uFEFF$csvString');

    await Share.shareXFiles(
      [XFile(file.path, mimeType: 'text/csv')],
      subject: '${exam.title} — Ranked OMR Results (CSV / Excel)',
      text: '${exam.title} (${ranked.length} students) — Ranked OMR Results (Dense Rank + Awards)',
    );
  }

  /// Exports printable A4 PDF Leaderboard sorted by Highest Score with Dense
  /// Ranking (`1, 1, 2, 3...`) and Awards (`First Award`, `Second Award`, `Third Award`).
  static Future<void> exportAndSharePdf({
    required Exam exam,
    required List<ScanResult> results,
  }) async {
    final doc = pw.Document();
    final ranked = DenseRanker.rankResults(results);
    final total = ranked.length;
    final avg = total == 0
        ? 0.0
        : ranked.fold<double>(0, (s, e) => s + e.result.score) / total;
    final highest = total == 0 ? 0.0 : ranked.first.result.score;

    doc.addPage(
      pw.MultiPage(
        pageFormat: PdfPageFormat.a4,
        margin: const pw.EdgeInsets.all(24),
        build: (_) => [
          pw.Header(
            level: 0,
            child: pw.Column(
              crossAxisAlignment: pw.CrossAxisAlignment.start,
              children: [
                pw.Text(
                  '${exam.title} — Rank List',
                  style: pw.TextStyle(
                    fontSize: 18,
                    fontWeight: pw.FontWeight.bold,
                  ),
                ),
                pw.SizedBox(height: 4),
                pw.Text(
                  'Grade ${exam.grade} • ${exam.subject} • ${exam.totalQuestions} MCQs • '
                  'Dense Ranking (1,1,2,3) • Students: $total • Avg: ${avg.toStringAsFixed(2)} • Highest: ${highest.toStringAsFixed(2)}',
                  style: const pw.TextStyle(fontSize: 9.5, color: PdfColors.grey700),
                ),
              ],
            ),
          ),
          pw.SizedBox(height: 8),
          pw.TableHelper.fromTextArray(
            headerStyle: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 9.5),
            cellStyle: const pw.TextStyle(fontSize: 9),
            headerDecoration: const pw.BoxDecoration(color: PdfColors.grey200),
            headers: const [
              'Rank',
              'Award',
              'Roll No',
              'Student Name',
              'Correct',
              'Wrong',
              'Blank',
              'Score',
            ],
            data: ranked.map((entry) {
              final r = entry.result;
              return [
                '${entry.rank}',
                entry.award.isEmpty ? '-' : entry.award,
                r.studentRollNo,
                r.studentName?.isNotEmpty == true ? r.studentName! : '-',
                '${r.totalCorrect}',
                '${r.totalWrong}',
                '${r.totalBlank}',
                r.score.toStringAsFixed(2),
              ];
            }).toList(),
          ),
        ],
      ),
    );

    final dir = await getTemporaryDirectory();
    final file = File('${dir.path}/${_safeName(exam.title)}_ranked_results.pdf');
    await file.writeAsBytes(await doc.save());

    await Share.shareXFiles(
      [XFile(file.path, mimeType: 'application/pdf')],
      subject: '${exam.title} — Ranked OMR Results (PDF)',
      text: '${exam.title} ($total students) — Ranked Class Result Sheet (PDF)',
    );
  }
}
