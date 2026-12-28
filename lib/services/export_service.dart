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

  static Future<void> exportAndShareCsv({
    required Exam exam,
    required List<ScanResult> results,
  }) async {
    final fmt = DateFormat('yyyy-MM-dd HH:mm');
    final rows = <List<dynamic>>[
      [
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
      ...results.map((r) => [
            r.studentRollNo,
            r.studentName ?? '',
            r.totalCorrect,
            r.totalWrong,
            r.totalBlank,
            r.totalMultiple,
            r.score.toStringAsFixed(2),
            r.verifiedByTeacher ? 'Yes' : 'No',
            fmt.format(DateTime.fromMillisecondsSinceEpoch(r.scannedAt)),
          ]),
    ];

    final csvString = const ListToCsvConverter().convert(rows);
    final dir = await getTemporaryDirectory();
    final file = File('${dir.path}/${_safeName(exam.title)}_results.csv');
    await file.writeAsString(csvString);

    await Share.shareXFiles(
      [XFile(file.path, mimeType: 'text/csv')],
      subject: '${exam.title} — OMR Results (CSV)',
      text: '${exam.title} (${results.length} students) — OMR Results CSV',
    );
  }

  static Future<void> exportAndSharePdf({
    required Exam exam,
    required List<ScanResult> results,
  }) async {
    final doc = pw.Document();
    final total = results.length;
    final avg = total == 0
        ? 0.0
        : results.fold<double>(0, (s, r) => s + r.score) / total;
    final highest = total == 0
        ? 0.0
        : results.map((r) => r.score).reduce((a, b) => a > b ? a : b);

    doc.addPage(
      pw.MultiPage(
        pageFormat: PdfPageFormat.a4,
        margin: const pw.EdgeInsets.all(28),
        build: (_) => [
          pw.Header(
            level: 0,
            child: pw.Column(
              crossAxisAlignment: pw.CrossAxisAlignment.start,
              children: [
                pw.Text(
                  exam.title,
                  style: pw.TextStyle(
                    fontSize: 18,
                    fontWeight: pw.FontWeight.bold,
                  ),
                ),
                pw.SizedBox(height: 4),
                pw.Text(
                  'Grade ${exam.grade} • ${exam.subject} • ${exam.totalQuestions} MCQs • '
                  'Students: $total • Avg: ${avg.toStringAsFixed(2)} • Highest: ${highest.toStringAsFixed(2)}',
                  style: const pw.TextStyle(fontSize: 10, color: PdfColors.grey700),
                ),
              ],
            ),
          ),
          pw.SizedBox(height: 8),
          pw.TableHelper.fromTextArray(
            headerStyle: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 10),
            cellStyle: const pw.TextStyle(fontSize: 9.5),
            headerDecoration: const pw.BoxDecoration(color: PdfColors.grey200),
            headers: const [
              'Roll No',
              'Student Name',
              'Correct',
              'Wrong',
              'Blank',
              'Score',
              'Status',
            ],
            data: results
                .map((r) => [
                      r.studentRollNo,
                      r.studentName?.isNotEmpty == true ? r.studentName! : '-',
                      '${r.totalCorrect}',
                      '${r.totalWrong}',
                      '${r.totalBlank}',
                      r.score.toStringAsFixed(2),
                      r.verifiedByTeacher ? 'Verified' : 'Auto',
                    ])
                .toList(),
          ),
        ],
      ),
    );

    final dir = await getTemporaryDirectory();
    final file = File('${dir.path}/${_safeName(exam.title)}_results.pdf');
    await file.writeAsBytes(await doc.save());

    await Share.shareXFiles(
      [XFile(file.path, mimeType: 'application/pdf')],
      subject: '${exam.title} — OMR Results (PDF)',
      text: '${exam.title} ($total students) — Class Result Sheet (PDF)',
    );
  }
}
