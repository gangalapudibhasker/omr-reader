/// Single source of truth for the printable A4 100-MCQ + 3-digit Roll Number
/// OMR sheet (TEMPLATE v2).
///
/// Both the printable PDF (`templates/omr_sheet_100mcq_a4.pdf`) and the in-app
/// generator (`SheetPdfGenerator`) use these exact millimeter dimensions,
/// and `OmrProcessor` warps the 4 detected registration mark centers onto
/// the exact corresponding canonical pixel canvas (`pxPerMm = 7`).
class OmrSheetTemplate {
  const OmrSheetTemplate._();

  // Physical A4 page (mm)
  static const double pageWidthMm = 210.0;
  static const double pageHeightMm = 297.0;

  // 4 solid black square registration (fiducial) marks (mm)
  static const double fiducialSizeMm = 8.0;
  static const double fiducialCenterOffsetMm = 14.0;

  // Canonical inner rectangle bounded by the 4 fiducial centers (mm)
  static const double innerWidthMm =
      pageWidthMm - 2 * fiducialCenterOffsetMm; // 182.0 mm
  static const double innerHeightMm =
      pageHeightMm - 2 * fiducialCenterOffsetMm; // 269.0 mm

  // Warped OpenCV canvas size (exact 7 px/mm -> zero rounding skew)
  static const double pxPerMm = 7.0;
  static const int warpWidth = 1274; // 182 * 7
  static const int warpHeight = 1883; // 269 * 7

  // Asymmetric top-left orientation marker bar (in canonical inner mm)
  // Used to detect and auto-rotate upside-down (180°) scans.
  static const double orientBarXMm = 10.0;
  static const double orientBarYMm = 6.0;
  static const double orientBarWidthMm = 10.0;
  static const double orientBarHeightMm = 4.0;

  // Handwritten Student Name crop box (canonical inner mm).
  // Outer printed box is x:5..123, y:28..40 mm. We crop inward (y:31.2..39.6)
  // so the tiny printed "STUDENT NAME" label and border lines stay excluded,
  // but tall capitals are no longer clipped at the top — clipping them was the
  // main reason on-device OCR returned an empty name.
  static const double nameCropXMm = 6.2;
  static const double nameCropYMm = 31.2;
  static const double nameCropWidthMm = 115.6;
  static const double nameCropHeightMm = 8.4;

  // -------- 3-Digit Roll Number Bubble Grid (000 - 999) --------
  // Positioned on the top-right inside the canonical area, with clear quiet
  // zones from both the header boxes (left) and TR fiducial square (right/top).
  static const int rollDigits = 3; // Hundreds, Tens, Ones
  static const double rollBoxLeftMm = 131.0;
  static const double rollBoxTopMm = 7.0;
  static const double rollBoxWidthMm = 41.0; // right edge = 172 mm (6 mm clear of TR mark)
  static const double rollBoxHeightMm = 56.0; // bottom edge = 63 mm
  static const double rollLabelWidthMm = 8.0; // digit labels 0..9 on left
  static const double rollColWidthMm = 10.5; // 3 * 10.5 = 31.5 mm
  static const double rollGridTopMm = 18.0; // leaves room for title & write-in boxes
  static const double rollRowPitchMm = 4.45; // 10 * 4.45 = 44.5 mm -> ends at 62.5 mm
  static const double rollBubbleRadiusMm = 1.7; // 3.4 mm diameter
  static const double rollSampleRadiusMm = 1.05; // inner sample box (~62% of radius)

  /// Center (x, y) in canonical inner mm for Roll Number digit column [col]
  /// (`0..2`, left-to-right) and digit value [digit] (`0..9`).
  static (double xMm, double yMm) rollBubbleCenterMm(int col, int digit) {
    final xMm = rollBoxLeftMm + rollLabelWidthMm + (col + 0.5) * rollColWidthMm;
    final yMm = rollGridTopMm + (digit + 0.5) * rollRowPitchMm;
    return (xMm, yMm);
  }

  // -------- 100-MCQ Answer Grid: 4 columns × 25 rows × 4 options --------
  static const List<String> options = ['A', 'B', 'C', 'D'];
  static const int totalQuestions = 100;
  static const int columnCount = 4;
  static const int questionsPerColumn = 25;

  // Symmetrical horizontal layout inside 182 mm inner width:
  // 5.0 + (4 * (7.5 + 4 * 7.75)) + (3 * 6.0) + 5.0 = 182.0 mm
  static const double gridMarginXMm = 5.0;
  static const double labelWidthMm = 7.5;
  static const double optionCellWidthMm = 7.75;
  static const double columnGutterMm = 6.0;
  static const double columnTotalWidthMm = labelWidthMm + 4 * optionCellWidthMm; // 38.5 mm

  // Vertical grid layout inside 269 mm inner height (below header divider at 64.5 mm)
  static const double gridTopMm = 71.0;
  static const double rowPitchMm = 7.5; // 25 * 7.5 = 187.5 mm -> ends at 258.5 mm

  // Bubble appearance & inner sampling radius
  static const double bubbleRadiusMm = 2.4; // 4.8 mm diameter
  /// Sample strictly inside the printed circle border so empty outlines never bias reads.
  static const double sampleRadiusMm = 1.55; // ~65% of bubbleRadiusMm

  /// Center (x, y) in canonical inner millimeters for question [qNum] (1..100)
  /// and option index [optIndex] (0=A, 1=B, 2=C, 3=D).
  static (double xMm, double yMm) bubbleCenterMm(int qNum, int optIndex) {
    final zeroIdx = qNum - 1;
    final col = zeroIdx ~/ questionsPerColumn;
    final row = zeroIdx % questionsPerColumn;

    final colStartX = gridMarginXMm + col * (columnTotalWidthMm + columnGutterMm);
    final xMm = colStartX + labelWidthMm + (optIndex + 0.5) * optionCellWidthMm;
    final yMm = gridTopMm + (row + 0.5) * rowPitchMm;
    return (xMm, yMm);
  }

  /// Left edge of column [col] (0..3) in canonical inner mm.
  static double columnStartXMm(int col) =>
      gridMarginXMm + col * (columnTotalWidthMm + columnGutterMm);
}
