import 'dart:io';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:share_plus/share_plus.dart';
import '../core/omr_sheet_template.dart';

/// Generates an exact A4 printable 100-MCQ + 3-digit Roll Number OMR Answer
/// Sheet (TEMPLATE v2 — APMF Edition) matching `OmrSheetTemplate`.
class SheetPdfGenerator {
  const SheetPdfGenerator._();

  static const double _mm = PdfPageFormat.mm;
  static const double _o = OmrSheetTemplate.fiducialCenterOffsetMm;
  static const String examDateText = '09 January 2027';
  static const String forumName = 'ANDHRA PRADESH MATHEMATICS FORUM (APMF)';

  static Future<File> generateBlankSheet({required String examTitle}) async {
    final doc = pw.Document();
    pw.MemoryImage? logoImage;
    try {
      final data = await rootBundle.load('assets/images/apmf_logo.jpg');
      logoImage = pw.MemoryImage(data.buffer.asUint8List());
    } catch (_) {
      logoImage = null;
    }

    doc.addPage(
      pw.Page(
        pageFormat: PdfPageFormat.a4,
        margin: pw.EdgeInsets.zero,
        build: (_) => pw.Stack(
          children: [
            // Vector graphics layer (exact mm coordinates)
            pw.CustomPaint(
              size: const PdfPoint(
                OmrSheetTemplate.pageWidthMm * _mm,
                OmrSheetTemplate.pageHeightMm * _mm,
              ),
              painter: (PdfGraphics canvas, PdfPoint size) {
                double px(double xMm) => xMm * _mm;
                double py(double yMm) =>
                    (OmrSheetTemplate.pageHeightMm - yMm) * _mm;

                // 1. Four solid black corner registration marks (8x8 mm)
                const s = OmrSheetTemplate.fiducialSizeMm;
                canvas.setFillColor(PdfColors.black);
                for (final c in const [
                  (_o, _o),
                  (OmrSheetTemplate.pageWidthMm - _o, _o),
                  (
                    OmrSheetTemplate.pageWidthMm - _o,
                    OmrSheetTemplate.pageHeightMm - _o
                  ),
                  (_o, OmrSheetTemplate.pageHeightMm - _o),
                ]) {
                  canvas.drawRect(
                    px(c.$1 - s / 2),
                    py(c.$2 + s / 2),
                    s * _mm,
                    s * _mm,
                  );
                  canvas.fillPath();
                }

                // 2. Asymmetric top-left orientation marker bar
                canvas.drawRect(
                  px(_o + OmrSheetTemplate.orientBarXMm),
                  py(
                    _o +
                        OmrSheetTemplate.orientBarYMm +
                        OmrSheetTemplate.orientBarHeightMm,
                  ),
                  OmrSheetTemplate.orientBarWidthMm * _mm,
                  OmrSheetTemplate.orientBarHeightMm * _mm,
                );
                canvas.fillPath();

                // 3. STUDENT NAME box (locked to OCR crop box)
                canvas.setStrokeColor(PdfColors.grey800);
                canvas.setLineWidth(0.65);
                canvas.drawRect(px(_o + 5), py(_o + 40), 118 * _mm, 12 * _mm);
                canvas.strokePath();

                // 4. Date & Subject boxes (CLASS / SECTION removed)
                canvas.setFillColor(PdfColor.fromHex('#F0F5FF'));
                canvas.drawRect(px(_o + 5), py(_o + 55.5), 62 * _mm, 11 * _mm);
                canvas.fillAndStrokePath();

                canvas.setFillColor(PdfColor.fromHex('#F5FAF9'));
                canvas.drawRect(px(_o + 71), py(_o + 55.5), 52 * _mm, 11 * _mm);
                canvas.fillAndStrokePath();

                // 5. Right header: 3-digit Roll Number Bubble Box
                const rx = _o + OmrSheetTemplate.rollBoxLeftMm;
                const ry = _o + OmrSheetTemplate.rollBoxTopMm;
                canvas.setStrokeColor(PdfColors.black);
                canvas.setLineWidth(0.65);
                canvas.drawRect(
                  px(rx),
                  py(ry + OmrSheetTemplate.rollBoxHeightMm),
                  OmrSheetTemplate.rollBoxWidthMm * _mm,
                  OmrSheetTemplate.rollBoxHeightMm * _mm,
                );
                canvas.strokePath();

                canvas.setStrokeColor(PdfColors.grey700);
                canvas.setLineWidth(0.5);
                for (int col = 0; col < OmrSheetTemplate.rollDigits; col++) {
                  final bx = rx +
                      OmrSheetTemplate.rollLabelWidthMm +
                      col * OmrSheetTemplate.rollColWidthMm +
                      0.75;
                  canvas.drawRect(
                    px(bx),
                    py(_o + 16.8),
                    (OmrSheetTemplate.rollColWidthMm - 1.5) * _mm,
                    5.2 * _mm,
                  );
                  canvas.strokePath();
                }

                // Roll Number bubbles (3 cols × 10 digits)
                canvas.setStrokeColor(PdfColors.black);
                canvas.setLineWidth(0.55);
                for (int col = 0; col < OmrSheetTemplate.rollDigits; col++) {
                  for (int d = 0; d <= 9; d++) {
                    final (cxIn, cyIn) =
                        OmrSheetTemplate.rollBubbleCenterMm(col, d);
                    canvas.drawEllipse(
                      px(_o + cxIn),
                      py(_o + cyIn),
                      OmrSheetTemplate.rollBubbleRadiusMm * _mm,
                      OmrSheetTemplate.rollBubbleRadiusMm * _mm,
                    );
                    canvas.strokePath();
                  }
                }

                // 6. Header divider line
                canvas.setStrokeColor(PdfColor.fromHex('#0F3D8A'));
                canvas.setLineWidth(0.9);
                canvas.drawLine(
                  px(_o + 5),
                  py(_o + 64.5),
                  px(_o + OmrSheetTemplate.innerWidthMm - 5),
                  py(_o + 64.5),
                );
                canvas.strokePath();

                // 7. 100-MCQ Column frames
                const gridH = OmrSheetTemplate.questionsPerColumn *
                    OmrSheetTemplate.rowPitchMm;
                for (int col = 0; col < OmrSheetTemplate.columnCount; col++) {
                  final left = _o + OmrSheetTemplate.columnStartXMm(col);
                  canvas.setStrokeColor(PdfColors.grey500);
                  canvas.setLineWidth(0.45);
                  canvas.drawRect(
                    px(left),
                    py(_o + OmrSheetTemplate.gridTopMm + gridH),
                    OmrSheetTemplate.columnTotalWidthMm * _mm,
                    gridH * _mm,
                  );
                  canvas.strokePath();
                }

                // 8. All 100 × 4 = 400 answer bubbles
                canvas.setStrokeColor(PdfColors.black);
                canvas.setLineWidth(0.65);
                for (int q = 1; q <= OmrSheetTemplate.totalQuestions; q++) {
                  for (int opt = 0; opt < 4; opt++) {
                    final (cxInner, cyInner) =
                        OmrSheetTemplate.bubbleCenterMm(q, opt);
                    canvas.drawEllipse(
                      px(_o + cxInner),
                      py(_o + cyInner),
                      OmrSheetTemplate.bubbleRadiusMm * _mm,
                      OmrSheetTemplate.bubbleRadiusMm * _mm,
                    );
                    canvas.strokePath();
                  }
                }
              },
            ),

            // APMF Logo
            if (logoImage != null)
              pw.Positioned(
                left: (_o + 4.8) * _mm,
                top: (_o + 11.5) * _mm,
                child: pw.Image(
                  logoImage,
                  width: 15.6 * _mm,
                  height: 13.5 * _mm,
                  fit: pw.BoxFit.contain,
                ),
              ),

            // Forum name & title
            pw.Positioned(
              left: (_o + (logoImage != null ? 22.8 : 5.0)) * _mm,
              top: (_o + 12.2) * _mm,
              child: pw.SizedBox(
                width: (logoImage != null ? 100 : 118) * _mm,
                child: pw.Column(
                  crossAxisAlignment: pw.CrossAxisAlignment.start,
                  children: [
                    pw.Text(
                      forumName,
                      style: pw.TextStyle(
                        fontSize: 8.8,
                        fontWeight: pw.FontWeight.bold,
                        color: PdfColor.fromHex('#0F3D8A'),
                      ),
                    ),
                    pw.SizedBox(height: 0.7 * _mm),
                    pw.Text(
                      'CLASS X - OMR ANSWER SHEET (100 MCQs)',
                      style: pw.TextStyle(
                        fontSize: 9.8,
                        fontWeight: pw.FontWeight.bold,
                      ),
                    ),
                    pw.SizedBox(height: 0.7 * _mm),
                    pw.Text(
                      'Fill bubbles completely with dark pen or HB pencil. Keep 4 corner squares clean.',
                      style: const pw.TextStyle(
                        fontSize: 6.1,
                        color: PdfColors.grey700,
                      ),
                    ),
                  ],
                ),
              ),
            ),

            pw.Positioned(
              left: (_o + 6.5) * _mm,
              top: (_o + 29.0) * _mm,
              child: pw.Text(
                'STUDENT NAME  (WRITE IN CAPITAL LETTERS)',
                style: pw.TextStyle(
                  fontSize: 5.8,
                  color: PdfColors.grey700,
                  fontWeight: pw.FontWeight.bold,
                ),
              ),
            ),

            // Pre-printed Date & Subject
            pw.Positioned(
              left: (_o + 6.8) * _mm,
              top: (_o + 45.8) * _mm,
              child: pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.start,
                children: [
                  pw.Text(
                    'EXAM DATE',
                    style: pw.TextStyle(
                      fontSize: 5.8,
                      color: PdfColors.grey700,
                      fontWeight: pw.FontWeight.bold,
                    ),
                  ),
                  pw.SizedBox(height: 0.8 * _mm),
                  pw.Text(
                    examDateText,
                    style: pw.TextStyle(
                      fontSize: 9.6,
                      fontWeight: pw.FontWeight.bold,
                      color: PdfColor.fromHex('#0F3D8A'),
                    ),
                  ),
                ],
              ),
            ),
            pw.Positioned(
              left: (_o + 72.8) * _mm,
              top: (_o + 45.8) * _mm,
              child: pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.start,
                children: [
                  pw.Text(
                    'SUBJECT',
                    style: pw.TextStyle(
                      fontSize: 5.8,
                      color: PdfColors.grey700,
                      fontWeight: pw.FontWeight.bold,
                    ),
                  ),
                  pw.SizedBox(height: 0.8 * _mm),
                  pw.Text(
                    'MATHEMATICS',
                    style: pw.TextStyle(
                      fontSize: 9.6,
                      fontWeight: pw.FontWeight.bold,
                      color: PdfColor.fromHex('#00796B'),
                    ),
                  ),
                ],
              ),
            ),

            pw.Positioned(
              left: (_o + 5) * _mm,
              top: (_o + 58.6) * _mm,
              child: pw.Text(
                'Bubble your 3-digit Roll No. on the right (e.g., 7 -> 007, 42 -> 042).',
                style: const pw.TextStyle(fontSize: 6.3, color: PdfColors.grey700),
              ),
            ),

            // Roll Number box title & digit labels (0..9)
            pw.Positioned(
              left: (_o + OmrSheetTemplate.rollBoxLeftMm) * _mm,
              top: (_o + OmrSheetTemplate.rollBoxTopMm + 1.0) * _mm,
              child: pw.SizedBox(
                width: OmrSheetTemplate.rollBoxWidthMm * _mm,
                child: pw.Center(
                  child: pw.Text(
                    'ROLL NUMBER (000-999)',
                    style: pw.TextStyle(
                      fontSize: 5.8,
                      fontWeight: pw.FontWeight.bold,
                    ),
                  ),
                ),
              ),
            ),
            for (int d = 0; d <= 9; d++)
              pw.Positioned(
                left: (_o + OmrSheetTemplate.rollBoxLeftMm) * _mm,
                top: (_o +
                        OmrSheetTemplate.rollGridTopMm +
                        (d + 0.5) * OmrSheetTemplate.rollRowPitchMm -
                        1.4) *
                    _mm,
                child: pw.SizedBox(
                  width: (OmrSheetTemplate.rollLabelWidthMm - 1.2) * _mm,
                  child: pw.Align(
                    alignment: pw.Alignment.centerRight,
                    child: pw.Text(
                      '$d',
                      style: pw.TextStyle(
                        fontSize: 6.5,
                        fontWeight: pw.FontWeight.bold,
                        color: PdfColors.grey800,
                      ),
                    ),
                  ),
                ),
              ),

            // Column headers (A, B, C, D)
            for (int col = 0; col < OmrSheetTemplate.columnCount; col++)
              for (int opt = 0; opt < 4; opt++)
                pw.Positioned(
                  left: (_o +
                          OmrSheetTemplate.columnStartXMm(col) +
                          OmrSheetTemplate.labelWidthMm +
                          opt * OmrSheetTemplate.optionCellWidthMm) *
                      _mm,
                  top: (_o + OmrSheetTemplate.gridTopMm - 4.5) * _mm,
                  child: pw.SizedBox(
                    width: OmrSheetTemplate.optionCellWidthMm * _mm,
                    child: pw.Center(
                      child: pw.Text(
                        OmrSheetTemplate.options[opt],
                        style: pw.TextStyle(
                          fontSize: 7.4,
                          fontWeight: pw.FontWeight.bold,
                        ),
                      ),
                    ),
                  ),
                ),

            // Question numbers 01..100 aligned to every row center
            for (int q = 1; q <= OmrSheetTemplate.totalQuestions; q++)
              () {
                final zeroIdx = q - 1;
                final col = zeroIdx ~/ OmrSheetTemplate.questionsPerColumn;
                final row = zeroIdx % OmrSheetTemplate.questionsPerColumn;
                final leftMm = _o + OmrSheetTemplate.columnStartXMm(col);
                final centerYMm = _o +
                    OmrSheetTemplate.gridTopMm +
                    (row + 0.5) * OmrSheetTemplate.rowPitchMm;
                return pw.Positioned(
                  left: leftMm * _mm,
                  top: (centerYMm - 1.55) * _mm,
                  child: pw.SizedBox(
                    width: (OmrSheetTemplate.labelWidthMm - 0.8) * _mm,
                    child: pw.Align(
                      alignment: pw.Alignment.centerRight,
                      child: pw.Text(
                        q.toString().padLeft(2, '0'),
                        style: pw.TextStyle(
                          fontSize: 6.8,
                          fontWeight: pw.FontWeight.bold,
                          color: PdfColors.grey800,
                        ),
                      ),
                    ),
                  ),
                );
              }(),

            // Subtle print-scale footer note
            pw.Positioned(
              left: (_o + 5) * _mm,
              top: (_o + OmrSheetTemplate.innerHeightMm - 6.0) * _mm,
              child: pw.Text(
                'APMF  |  TEMPLATE v2  |  100 MCQ + ROLL NO. BUBBLES  |  $examDateText  |  PRINT A4 AT 100% SCALE',
                style: const pw.TextStyle(fontSize: 5.8, color: PdfColors.grey600),
              ),
            ),
          ],
        ),
      ),
    );

    final dir = await getTemporaryDirectory();
    final file = File('${dir.path}/omr_sheet_100mcq_a4.pdf');
    await file.writeAsBytes(await doc.save());
    return file;
  }

  static Future<void> shareBlankSheet({required String examTitle}) async {
    final file = await generateBlankSheet(examTitle: examTitle);
    await Share.shareXFiles(
      [XFile(file.path, mimeType: 'application/pdf')],
      subject: 'APMF Class X OMR Sheet (09 January 2027)',
      text: 'Print at 100% scale (A4, do not fit-to-page) for accurate scanning.',
    );
  }
}
