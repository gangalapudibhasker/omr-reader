import 'dart:io';
import 'package:csv/csv.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import 'package:share_plus/share_plus.dart';
import '../models/omr_models.dart';

class ExportService {
  const ExportService._();

  static final PdfColor _navy = PdfColor.fromHex('#0F3D8A');
  static final PdfColor _primary = PdfColor.fromHex('#1565C0');
  static final PdfColor _teal = PdfColor.fromHex('#00796B');
  static final PdfColor _gold = PdfColor.fromHex('#D97706');
  static final PdfColor _goldBg = PdfColor.fromHex('#FEF3C7');
  static final PdfColor _goldBorder = PdfColor.fromHex('#F59E0B');
  static final PdfColor _silver = PdfColor.fromHex('#475569');
  static final PdfColor _bronze = PdfColor.fromHex('#9A3412');
  static final PdfColor _purple = PdfColor.fromHex('#6D28D9');
  static final PdfColor _green = PdfColor.fromHex('#15803D');
  static final PdfColor _red = PdfColor.fromHex('#B91C1C');
  static final PdfColor _rowAlt = PdfColor.fromHex('#F1F5F9');
  static final PdfColor _border = PdfColor.fromHex('#CBD5E1');
  static final PdfColor _muted = PdfColor.fromHex('#64748B');

  static String _safeName(String title) =>
      title.replaceAll(RegExp(r'[^a-zA-Z0-9_-]+'), '_');

  static PdfColor _rankColor(int rank) => switch (rank) {
        1 => _gold,
        2 => _silver,
        3 => _bronze,
        4 => _primary,
        5 => _teal,
        _ => PdfColor.fromHex('#334155'),
      };

  static PdfColor _rankBg(int rank) => switch (rank) {
        1 => PdfColor.fromHex('#FEF3C7'),
        2 => PdfColor.fromHex('#E2E8F0'),
        3 => PdfColor.fromHex('#FFEDD5'),
        4 => PdfColor.fromHex('#DBEAFE'),
        5 => PdfColor.fromHex('#CCFBF1'),
        _ => PdfColor.fromHex('#F1F5F9'),
      };

  /// Builds the colorful, print-ready A4 PDF report with a Top 1-5 Ranks box.
  static Future<Uint8List> buildRankedPdfBytes({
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
    final topAwardCount = ranked.where((e) => e.rank <= 3).length;

    // Load APMF logo for the colorful PDF header banner.
    pw.MemoryImage? apmfLogo;
    try {
      final logoData = await rootBundle.load('assets/images/apmf_logo.jpg');
      apmfLogo = pw.MemoryImage(logoData.buffer.asUint8List());
    } catch (_) {
      apmfLogo = null;
    }

    // Show all Top 1-5 rank holders (cap at 10 rows in case of massive ties).
    final topFive = ranked.where((e) => e.rank <= 5).take(10).toList();
    final dateStr = DateFormat('dd MMM yyyy, hh:mm a').format(DateTime.now());

    doc.addPage(
      pw.MultiPage(
        pageFormat: PdfPageFormat.a4,
        margin: const pw.EdgeInsets.fromLTRB(24, 24, 24, 28),
        footer: (ctx) => pw.Container(
          margin: const pw.EdgeInsets.only(top: 8),
          padding: const pw.EdgeInsets.only(top: 6),
          decoration: pw.BoxDecoration(
            border: pw.Border(top: pw.BorderSide(color: _border, width: 0.6)),
          ),
          child: pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: [
              pw.Text(
                '${exam.title} • Dense Ranking (1, 1, 2, 3) • Generated $dateStr',
                style: pw.TextStyle(fontSize: 7.5, color: _muted),
              ),
              pw.Text(
                'Page ${ctx.pageNumber} of ${ctx.pagesCount}',
                style: pw.TextStyle(
                  fontSize: 7.5,
                  color: _muted,
                  fontWeight: pw.FontWeight.bold,
                ),
              ),
            ],
          ),
        ),
        build: (_) => [
          // 1. Vibrant Header Banner
          pw.Container(
            width: double.infinity,
            padding: const pw.EdgeInsets.symmetric(horizontal: 18, vertical: 16),
            decoration: pw.BoxDecoration(
              color: _navy,
              borderRadius: pw.BorderRadius.circular(10),
              border: pw.Border(
                bottom: pw.BorderSide(color: _goldBorder, width: 4),
              ),
            ),
            child: pw.Row(
              mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
              crossAxisAlignment: pw.CrossAxisAlignment.center,
              children: [
                if (apmfLogo != null)
                  pw.Container(
                    margin: const pw.EdgeInsets.only(right: 12),
                    padding: const pw.EdgeInsets.all(3),
                    decoration: pw.BoxDecoration(
                      color: PdfColors.white,
                      borderRadius: pw.BorderRadius.circular(8),
                    ),
                    child: pw.Image(
                      apmfLogo,
                      width: 44,
                      height: 38,
                      fit: pw.BoxFit.contain,
                    ),
                  ),
                pw.Expanded(
                  child: pw.Column(
                    crossAxisAlignment: pw.CrossAxisAlignment.start,
                    children: [
                      pw.Text(
                        'ANDHRA PRADESH MATHEMATICS FORUM (APMF)',
                        style: pw.TextStyle(
                          color: _goldBg,
                          fontSize: 8.5,
                          fontWeight: pw.FontWeight.bold,
                        ),
                      ),
                      pw.SizedBox(height: 2),
                      pw.Text(
                        exam.title.toUpperCase(),
                        style: pw.TextStyle(
                          color: PdfColors.white,
                          fontSize: 15.5,
                          fontWeight: pw.FontWeight.bold,
                        ),
                      ),
                      pw.SizedBox(height: 3),
                      pw.Text(
                        '09 January 2027  |  Class ${exam.grade}  |  ${exam.subject}  |  ${exam.totalQuestions} MCQs',
                        style: pw.TextStyle(
                          color: PdfColor.fromHex('#DBEAFE'),
                          fontSize: 8.8,
                        ),
                      ),
                    ],
                  ),
                ),
                pw.Container(
                  padding: const pw.EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: pw.BoxDecoration(
                    color: _gold,
                    borderRadius: pw.BorderRadius.circular(6),
                  ),
                  child: pw.Text(
                    'RANK REPORT',
                    style: pw.TextStyle(
                      color: PdfColors.white,
                      fontSize: 8.5,
                      fontWeight: pw.FontWeight.bold,
                    ),
                  ),
                ),
              ],
            ),
          ),
          pw.SizedBox(height: 12),

          // 2. Colorful KPI Summary Cards
          pw.Row(
            children: [
              _kpiCard('TOTAL STUDENTS', '$total', _primary),
              pw.SizedBox(width: 8),
              _kpiCard('HIGHEST SCORE', highest.toStringAsFixed(1), _gold),
              pw.SizedBox(width: 8),
              _kpiCard('CLASS AVERAGE', avg.toStringAsFixed(1), _teal),
              pw.SizedBox(width: 8),
              _kpiCard('TOP 3 WINNERS', '$topAwardCount', _purple),
            ],
          ),
          pw.SizedBox(height: 14),

          // 3. Dedicated Top 1-5 Rank Holders Showcase Box
          if (topFive.isNotEmpty) ...[
            pw.Container(
              width: double.infinity,
              padding: const pw.EdgeInsets.all(12),
              decoration: pw.BoxDecoration(
                color: _goldBg,
                borderRadius: pw.BorderRadius.circular(10),
                border: pw.Border.all(color: _goldBorder, width: 1.4),
              ),
              child: pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.start,
                children: [
                  pw.Row(
                    mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                    children: [
                      pw.Text(
                        'TOP 5 RANK HOLDERS',
                        style: pw.TextStyle(
                          fontSize: 11.5,
                          fontWeight: pw.FontWeight.bold,
                          color: PdfColor.fromHex('#78350F'),
                        ),
                      ),
                      pw.Text(
                        'Dense Ranking (1, 1, 2, 3)',
                        style: pw.TextStyle(
                          fontSize: 8,
                          color: PdfColor.fromHex('#92400E'),
                        ),
                      ),
                    ],
                  ),
                  pw.SizedBox(height: 8),
                  ...topFive.map((entry) {
                    final r = entry.result;
                    final badgeCol = _rankColor(entry.rank);
                    final displayName =
                        r.studentName?.trim().isNotEmpty == true
                            ? r.studentName!.trim()
                            : 'Student (Roll ${r.studentRollNo})';
                    return pw.Container(
                      margin: const pw.EdgeInsets.only(bottom: 5),
                      padding: const pw.EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 6,
                      ),
                      decoration: pw.BoxDecoration(
                        color: PdfColors.white,
                        borderRadius: pw.BorderRadius.circular(6),
                        border: pw.Border.all(color: _rankBg(entry.rank), width: 1.2),
                      ),
                      child: pw.Row(
                        children: [
                          pw.Container(
                            width: 34,
                            padding: const pw.EdgeInsets.symmetric(vertical: 3),
                            decoration: pw.BoxDecoration(
                              color: badgeCol,
                              borderRadius: pw.BorderRadius.circular(4),
                            ),
                            child: pw.Center(
                              child: pw.Text(
                                '#${entry.rank}',
                                style: pw.TextStyle(
                                  color: PdfColors.white,
                                  fontSize: 9,
                                  fontWeight: pw.FontWeight.bold,
                                ),
                              ),
                            ),
                          ),
                          pw.SizedBox(width: 10),
                          pw.Expanded(
                            child: pw.Column(
                              crossAxisAlignment: pw.CrossAxisAlignment.start,
                              children: [
                                pw.Text(
                                  displayName,
                                  style: pw.TextStyle(
                                    fontSize: 10,
                                    fontWeight: pw.FontWeight.bold,
                                    color: PdfColor.fromHex('#0F172A'),
                                  ),
                                ),
                                pw.Text(
                                  'Roll No: ${r.studentRollNo}  •  Correct: ${r.totalCorrect}  •  Wrong: ${r.totalWrong}',
                                  style: pw.TextStyle(fontSize: 7.8, color: _muted),
                                ),
                              ],
                            ),
                          ),
                          if (entry.award.isNotEmpty)
                            pw.Container(
                              margin: const pw.EdgeInsets.only(right: 8),
                              padding: const pw.EdgeInsets.symmetric(
                                horizontal: 7,
                                vertical: 3,
                              ),
                              decoration: pw.BoxDecoration(
                                color: _rankBg(entry.rank),
                                borderRadius: pw.BorderRadius.circular(10),
                              ),
                              child: pw.Text(
                                entry.award.toUpperCase(),
                                style: pw.TextStyle(
                                  color: badgeCol,
                                  fontSize: 7.2,
                                  fontWeight: pw.FontWeight.bold,
                                ),
                              ),
                            ),
                          pw.Container(
                            padding: const pw.EdgeInsets.symmetric(
                              horizontal: 9,
                              vertical: 4,
                            ),
                            decoration: pw.BoxDecoration(
                              color: _navy,
                              borderRadius: pw.BorderRadius.circular(5),
                            ),
                            child: pw.Text(
                              r.score.toStringAsFixed(1),
                              style: pw.TextStyle(
                                color: PdfColors.white,
                                fontSize: 10,
                                fontWeight: pw.FontWeight.bold,
                              ),
                            ),
                          ),
                        ],
                      ),
                    );
                  }),
                ],
              ),
            ),
            pw.SizedBox(height: 16),
          ],

          // 4. Full Class Rank Table
          pw.Text(
            'COMPLETE CLASS RESULT LIST',
            style: pw.TextStyle(
              fontSize: 10.5,
              fontWeight: pw.FontWeight.bold,
              color: _navy,
            ),
          ),
          pw.SizedBox(height: 6),
          pw.Table(
            border: pw.TableBorder.all(color: _border, width: 0.5),
            columnWidths: const {
              0: pw.FixedColumnWidth(34),
              1: pw.FixedColumnWidth(68),
              2: pw.FixedColumnWidth(46),
              3: pw.FlexColumnWidth(2.6),
              4: pw.FixedColumnWidth(38),
              5: pw.FixedColumnWidth(38),
              6: pw.FixedColumnWidth(36),
              7: pw.FixedColumnWidth(48),
            },
            children: [
              // Table Header
              pw.TableRow(
                decoration: pw.BoxDecoration(color: _primary),
                children: [
                  _th('Rank'),
                  _th('Award'),
                  _th('Roll'),
                  _th('Student Name', align: pw.TextAlign.left),
                  _th('Right'),
                  _th('Wrong'),
                  _th('Blank'),
                  _th('Score'),
                ],
              ),
              // Data Rows
              ...List.generate(ranked.length, (i) {
                final entry = ranked[i];
                final r = entry.result;
                final isTop3 = entry.rank <= 3;
                final bg = isTop3
                    ? _rankBg(entry.rank)
                    : (i.isOdd ? _rowAlt : PdfColors.white);
                final name = r.studentName?.trim().isNotEmpty == true
                    ? r.studentName!.trim()
                    : '-';

                return pw.TableRow(
                  decoration: pw.BoxDecoration(color: bg),
                  children: [
                    _td(
                      '#${entry.rank}',
                      bold: true,
                      color: _rankColor(entry.rank),
                    ),
                    _td(
                      entry.award.isEmpty ? '-' : entry.award,
                      bold: entry.award.isNotEmpty,
                      color: _rankColor(entry.rank),
                      fontSize: 7.5,
                    ),
                    _td(r.studentRollNo, bold: true),
                    _td(name, align: pw.TextAlign.left, bold: isTop3),
                    _td('${r.totalCorrect}', color: _green, bold: true),
                    _td('${r.totalWrong}', color: _red),
                    _td('${r.totalBlank}', color: _muted),
                    _td(
                      r.score.toStringAsFixed(1),
                      bold: true,
                      color: _navy,
                      fontSize: 9.2,
                    ),
                  ],
                );
              }),
            ],
          ),
        ],
      ),
    );

    return doc.save();
  }

  static pw.Widget _kpiCard(String label, String value, PdfColor accent) {
    return pw.Expanded(
      child: pw.Container(
        padding: const pw.EdgeInsets.symmetric(horizontal: 10, vertical: 9),
        decoration: pw.BoxDecoration(
          color: PdfColors.white,
          borderRadius: pw.BorderRadius.circular(7),
          border: pw.Border(
            left: pw.BorderSide(color: accent, width: 3.5),
            top: pw.BorderSide(color: _border, width: 0.6),
            right: pw.BorderSide(color: _border, width: 0.6),
            bottom: pw.BorderSide(color: _border, width: 0.6),
          ),
        ),
        child: pw.Column(
          crossAxisAlignment: pw.CrossAxisAlignment.start,
          children: [
            pw.Text(
              label,
              style: pw.TextStyle(
                fontSize: 6.5,
                color: _muted,
                fontWeight: pw.FontWeight.bold,
              ),
            ),
            pw.SizedBox(height: 2),
            pw.Text(
              value,
              style: pw.TextStyle(
                fontSize: 15,
                color: accent,
                fontWeight: pw.FontWeight.bold,
              ),
            ),
          ],
        ),
      ),
    );
  }

  static pw.Widget _th(String text, {pw.TextAlign align = pw.TextAlign.center}) {
    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(horizontal: 5, vertical: 6),
      child: pw.Text(
        text,
        textAlign: align,
        style: pw.TextStyle(
          color: PdfColors.white,
          fontSize: 8.2,
          fontWeight: pw.FontWeight.bold,
        ),
      ),
    );
  }

  static pw.Widget _td(
    String text, {
    pw.TextAlign align = pw.TextAlign.center,
    bool bold = false,
    PdfColor? color,
    double fontSize = 8.4,
  }) {
    return pw.Padding(
      padding: const pw.EdgeInsets.symmetric(horizontal: 5, vertical: 5),
      child: pw.Text(
        text,
        textAlign: align,
        style: pw.TextStyle(
          fontSize: fontSize,
          fontWeight: bold ? pw.FontWeight.bold : pw.FontWeight.normal,
          color: color ?? PdfColor.fromHex('#0F172A'),
        ),
      ),
    );
  }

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

  /// Shares the colorful PDF Rank Report via WhatsApp, Email, Drive, etc.
  static Future<void> exportAndSharePdf({
    required Exam exam,
    required List<ScanResult> results,
  }) async {
    final bytes = await buildRankedPdfBytes(exam: exam, results: results);
    final dir = await getTemporaryDirectory();
    final file = File('${dir.path}/${_safeName(exam.title)}_ranked_results.pdf');
    await file.writeAsBytes(bytes);

    await Share.shareXFiles(
      [XFile(file.path, mimeType: 'application/pdf')],
      subject: '${exam.title} — Colorful OMR Rank Report (PDF)',
      text: '${exam.title} (${results.length} students) — Top 5 Showcase + Full Rank List (PDF)',
    );
  }

  /// Opens the native Android/iOS print preview directly for the colorful PDF.
  static Future<void> printRankedPdf({
    required Exam exam,
    required List<ScanResult> results,
  }) async {
    final bytes = await buildRankedPdfBytes(exam: exam, results: results);
    await Printing.layoutPdf(
      name: '${_safeName(exam.title)}_ranked_results.pdf',
      onLayout: (_) async => bytes,
    );
  }
}
