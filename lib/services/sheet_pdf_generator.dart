import 'dart:io';
import 'package:path_provider/path_provider.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:share_plus/share_plus.dart';
import '../core/omr_sheet_template.dart';

/// Generates an exact A4 printable 100-MCQ OMR Answer Sheet whose registration
/// marks, orientation bar, and all 400 bubble centers match `OmrSheetTemplate`.
class SheetPdfGenerator {
  const SheetPdfGenerator._();

  static const double _mm = PdfPageFormat.mm;
  static const double _o = OmrSheetTemplate.fiducialCenterOffsetMm;

  static Future<File> generateBlankSheet({required String examTitle}) async {
    final doc = pw.Document();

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

                // 3. Student Name & Roll No boxes
                canvas.setStrokeColor(PdfColors.grey800);
                canvas.setLineWidth(0.6);
                canvas.drawRect(px(_o + 5), py(_o + 34), 112 * _mm, 9.5 * _mm);
                canvas.strokePath();
                canvas.drawRect(px(_o + 121), py(_o + 34), 56 * _mm, 9.5 * _mm);
                canvas.strokePath();

                // 4. Header divider line
                canvas.setLineWidth(0.8);
                canvas.drawLine(
                  px(_o + 5),
                  py(_o + 45.5),
                  px(_o + OmrSheetTemplate.innerWidthMm - 5),
                  py(_o + 45.5),
                );
                canvas.strokePath();

                // 5. Column border frames
                final gridH = OmrSheetTemplate.questionsPerColumn *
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

                // 6. All 100 × 4 = 400 answer bubbles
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

            // Header text
            pw.Positioned(
              left: (_o + 5) * _mm,
              top: (_o + 12.5) * _mm,
              child: pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.start,
                children: [
                  pw.Text(
                    examTitle.toUpperCase(),
                    style: pw.TextStyle(
                      fontSize: 12.5,
                      fontWeight: pw.FontWeight.bold,
                    ),
                  ),
                  pw.SizedBox(height: 1 * _mm),
                  pw.Text(
                    '100 MCQs • Fill bubbles completely with dark pen or HB pencil. Keep 4 corner squares clean.',
                    style: const pw.TextStyle(
                      fontSize: 7.5,
                      color: PdfColors.grey700,
                    ),
                  ),
                ],
              ),
            ),

            pw.Positioned(
              left: (_o + 6.5) * _mm,
              top: (_o + 25.5) * _mm,
              child: pw.Text(
                'STUDENT NAME',
                style: pw.TextStyle(
                  fontSize: 6.2,
                  color: PdfColors.grey700,
                  fontWeight: pw.FontWeight.bold,
                ),
              ),
            ),
            pw.Positioned(
              left: (_o + 122.5) * _mm,
              top: (_o + 25.5) * _mm,
              child: pw.Text(
                'ROLL NUMBER',
                style: pw.TextStyle(
                  fontSize: 6.2,
                  color: PdfColors.grey700,
                  fontWeight: pw.FontWeight.bold,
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
                  top: (_o + OmrSheetTemplate.gridTopMm - 4.8) * _mm,
                  child: pw.SizedBox(
                    width: OmrSheetTemplate.optionCellWidthMm * _mm,
                    child: pw.Center(
                      child: pw.Text(
                        OmrSheetTemplate.options[opt],
                        style: pw.TextStyle(
                          fontSize: 7.5,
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
                  top: (centerYMm - 1.6) * _mm,
                  child: pw.SizedBox(
                    width: (OmrSheetTemplate.labelWidthMm - 0.8) * _mm,
                    child: pw.Align(
                      alignment: pw.Alignment.centerRight,
                      child: pw.Text(
                        q.toString().padLeft(2, '0'),
                        style: pw.TextStyle(
                          fontSize: 7.0,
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
              top: (_o + OmrSheetTemplate.innerHeightMm - 6.5) * _mm,
              child: pw.Text(
                'TEMPLATE v1 • 100 MCQ • PRINT A4 AT 100% SCALE (DO NOT FIT TO PAGE)',
                style: const pw.TextStyle(fontSize: 6.2, color: PdfColors.grey600),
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
      subject: 'Printable A4 OMR Sheet (100 MCQs)',
      text: 'Print at 100% scale (A4, do not fit-to-page) for accurate scanning.',
    );
  }
}
