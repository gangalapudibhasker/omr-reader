import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' show Offset;
import 'package:opencv_dart/opencv_dart.dart' as cv;
import '../core/omr_sheet_template.dart';
import '../models/omr_models.dart';

class FramePayload {
  final Uint8List bytes;
  final int width;
  final int height;
  final int bytesPerRow;
  final bool isBgra;

  const FramePayload({
    required this.bytes,
    required this.width,
    required this.height,
    required this.bytesPerRow,
    required this.isBgra,
  });
}

class FrameDetectionResult {
  final bool aligned;
  final List<Offset>? normalizedCorners; // TL, TR, BR, BL in buffer 0..1
  final String message;

  const FrameDetectionResult({
    required this.aligned,
    this.normalizedCorners,
    required this.message,
  });
}

class OmrScanOutput {
  final List<QuestionRead> answers;
  final String warpedImagePath;
  final bool wasRotated180;
  final String detectedRollNo; // e.g., '042' or '0?2' if a digit is uncertain
  final bool rollNeedsReview;
  final String? nameCropImagePath; // Cropped STUDENT NAME strip for OCR + review

  const OmrScanOutput({
    required this.answers,
    required this.warpedImagePath,
    required this.wasRotated180,
    required this.detectedRollNo,
    required this.rollNeedsReview,
    this.nameCropImagePath,
  });
}

/// On-device OpenCV pipeline:
/// 1. Detect 4 solid black square fiducial marks (one per quadrant).
/// 2. Perspective-warp to canonical `1274 × 1883 px` (`7 px/mm`).
/// 3. Check asymmetric top-left orientation bar and auto-rotate 180° if upside down.
/// 4. Sample strictly inside the 400 bubble circles (100 Q × 4 options) using
///    adaptive thresholding + dual-criterion fill/contrast classification.
class OmrProcessor {
  const OmrProcessor._();

  // Calibrate these on ~10 real prints from your school printer if needed.
  static const double _minMarkFill = 0.28;
  static const double _minContrastGap = 0.15;
  static const double _minRollFill = 0.25;
  static const double _minRollGap = 0.12;

  /// Lightweight detection for live camera stream (run in a background isolate
/// via `compute`, never `Isolate.run` — see scanner_screen.dart).
  static FrameDetectionResult detectCornersFromFrame(FramePayload frame) {
    cv.Mat? raw;
    cv.Mat? gray;
    try {
      if (frame.isBgra) {
        final compact = _stripStride(
          frame.bytes,
          frame.width * 4,
          frame.bytesPerRow,
          frame.height,
        );
        raw = cv.Mat.fromList(
          frame.height,
          frame.width,
          cv.MatType.CV_8UC4,
          compact,
        );
        gray = cv.cvtColor(raw, cv.COLOR_BGRA2GRAY);
      } else {
        // Android YUV420: plane[0] is already single-channel grayscale luminance.
        final compact = _stripStride(
          frame.bytes,
          frame.width,
          frame.bytesPerRow,
          frame.height,
        );
        gray = cv.Mat.fromList(
          frame.height,
          frame.width,
          cv.MatType.CV_8UC1,
          compact,
        );
      }

      final corners = _findCornerRegistrationMarks(gray);
      if (corners == null) {
        return const FrameDetectionResult(
          aligned: false,
          message: 'Align all 4 black corner squares inside the frame',
        );
      }

      final normalized = corners
          .map((p) => Offset(p.x / gray!.cols, p.y / gray.rows))
          .toList(growable: false);
      final aligned = _validateQuadGeometry(corners, gray.cols, gray.rows);

      return FrameDetectionResult(
        aligned: aligned,
        normalizedCorners: normalized,
        message: aligned ? 'Aligned — hold steady' : 'Move closer & keep phone flat',
      );
    } finally {
      raw?.dispose();
      gray?.dispose();
    }
  }

  /// Full-resolution sheet deskew + Roll No. + 100-bubble extraction on a captured JPEG.
  static OmrScanOutput? processCapturedImage({
    required String inputPath,
    required String warpedOutputPath,
    String? nameCropOutputPath,
  }) {
    final bgr = cv.imread(inputPath, flags: cv.IMREAD_COLOR);
    if (bgr.isEmpty) {
      bgr.dispose();
      return null;
    }

    cv.Mat? gray;
    cv.Mat? warped;
    cv.Mat? rotated;
    cv.Mat? warpedBlur;
    cv.Mat? binary;
    cv.Mat? matrix;
    cv.VecPoint2f? srcPts;
    cv.VecPoint2f? dstPts;

    try {
      gray = cv.cvtColor(bgr, cv.COLOR_BGR2GRAY);
      final corners = _findCornerRegistrationMarks(gray);
      if (corners == null) return null;

      // Sheet lying sideways in the photo: rotate the corner order by 90°.
      // The orientation-bar check below then resolves the remaining 180°.
      double side(cv.Point2f a, cv.Point2f b) =>
          math.sqrt(math.pow(a.x - b.x, 2) + math.pow(a.y - b.y, 2));
      final sideways = side(corners[0], corners[1]) > side(corners[0], corners[3]);
      srcPts = cv.VecPoint2f.fromList(sideways
          ? [corners[3], corners[0], corners[1], corners[2]]
          : corners);
      dstPts = cv.VecPoint2f.fromList([
        cv.Point2f(0, 0),
        cv.Point2f(OmrSheetTemplate.warpWidth.toDouble(), 0),
        cv.Point2f(
          OmrSheetTemplate.warpWidth.toDouble(),
          OmrSheetTemplate.warpHeight.toDouble(),
        ),
        cv.Point2f(0, OmrSheetTemplate.warpHeight.toDouble()),
      ]);

      matrix = cv.getPerspectiveTransform2f(srcPts, dstPts);
      warped = cv.warpPerspective(
        gray,
        matrix,
        (OmrSheetTemplate.warpWidth, OmrSheetTemplate.warpHeight),
      );

      warpedBlur = cv.gaussianBlur(warped, (5, 5), 0);
      binary = cv.adaptiveThreshold(
        warpedBlur,
        255,
        cv.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv.THRESH_BINARY_INV,
        // The window must be much wider than a filled bubble (~34 px),
        // otherwise the centre of a solid mark reads as blank.
        101,
        15,
      );

      // Auto-orient upside-down scans using the asymmetric top-left bar.
      final wasRotated180 = _isUpsideDown(binary);
      final cv.Mat orientedGray;
      if (wasRotated180) {
        rotated = cv.rotate(warped, cv.ROTATE_180);
        final rotatedBinary = cv.rotate(binary, cv.ROTATE_180);
        binary.dispose();
        binary = rotatedBinary;
        orientedGray = rotated;
      } else {
        orientedGray = warped;
      }
      cv.imwrite(warpedOutputPath, orientedGray);

      // Save clean crop of the STUDENT NAME box for on-device ML Kit OCR + visual review.
      String? savedNameCrop;
      if (nameCropOutputPath != null) {
        const px = OmrSheetTemplate.pxPerMm;
        final nx = (OmrSheetTemplate.nameCropXMm * px).round().clamp(0, orientedGray.cols - 1);
        final ny = (OmrSheetTemplate.nameCropYMm * px).round().clamp(0, orientedGray.rows - 1);
        final nw = (OmrSheetTemplate.nameCropWidthMm * px).round().clamp(1, orientedGray.cols - nx);
        final nh = (OmrSheetTemplate.nameCropHeightMm * px).round().clamp(1, orientedGray.rows - ny);
        final nameRoi = orientedGray.region(cv.Rect(nx, ny, nw, nh));
        cv.imwrite(nameCropOutputPath, nameRoi);
        nameRoi.dispose();
        savedNameCrop = nameCropOutputPath;
      }

      final (rollNo, rollNeedsReview) = _extractRollNumber(binary);
      final answers = _extract100Bubbles(binary);
      return OmrScanOutput(
        answers: answers,
        warpedImagePath: warpedOutputPath,
        wasRotated180: wasRotated180,
        detectedRollNo: rollNo,
        rollNeedsReview: rollNeedsReview,
        nameCropImagePath: savedNameCrop,
      );
    } finally {
      srcPts?.dispose();
      dstPts?.dispose();
      matrix?.dispose();
      binary?.dispose();
      warpedBlur?.dispose();
      rotated?.dispose();
      warped?.dispose();
      gray?.dispose();
      bgr.dispose();
    }
  }

  /// Compares top-left orientation bar region vs its 180° mirrored bottom-right region.
  static bool _isUpsideDown(cv.Mat binary) {
    const px = OmrSheetTemplate.pxPerMm;
    final x = (OmrSheetTemplate.orientBarXMm * px).round();
    final y = (OmrSheetTemplate.orientBarYMm * px).round();
    final w = (OmrSheetTemplate.orientBarWidthMm * px).round();
    final h = (OmrSheetTemplate.orientBarHeightMm * px).round();

    final topRect = cv.Rect(x, y, w, h);
    final botRect = cv.Rect(
      binary.cols - x - w,
      binary.rows - y - h,
      w,
      h,
    );

    final topRoi = binary.region(topRect);
    final botRoi = binary.region(botRect);
    final topInk = cv.countNonZero(topRoi);
    final botInk = cv.countNonZero(botRoi);
    topRoi.dispose();
    botRoi.dispose();

    return botInk > topInk * 1.6 && botInk > (w * h * 0.25);
  }

  /// Finds the strongest solid square fiducial in each quadrant: [TL, TR, BR, BL].
  static List<cv.Point2f>? _findCornerRegistrationMarks(cv.Mat gray) {
    final blur = cv.gaussianBlur(gray, (5, 5), 0);
    final thresh = cv.adaptiveThreshold(
      blur,
      255,
      cv.ADAPTIVE_THRESH_GAUSSIAN_C,
      cv.THRESH_BINARY_INV,
      31,
      12,
    );
    final (contours, hierarchy) = cv.findContours(
      thresh,
      // RETR_LIST, not RETR_EXTERNAL: on a desk darker than the paper, the
      // paper edge forms one outer contour that would hide all four marks.
      cv.RETR_LIST,
      cv.CHAIN_APPROX_SIMPLE,
    );

    try {
      final imgArea = gray.rows * gray.cols.toDouble();
      final minArea = imgArea * 0.0003;
      final maxArea = imgArea * 0.03;

      final midX = gray.cols / 2.0;
      final midY = gray.rows / 2.0;
      final best = List<(double, cv.Point2f)?>.filled(4, null, growable: false);

      for (int i = 0; i < contours.length; i++) {
        final c = contours[i];
        final area = cv.contourArea(c);
        if (area < minArea || area > maxArea) continue;

        final rect = cv.boundingRect(c);
        final aspect = rect.width / math.max(rect.height, 1);
        if (aspect < 0.72 || aspect > 1.38) continue;

        final extent = area / math.max(rect.width * rect.height, 1);
        if (extent < 0.72) continue;

        final peri = cv.arcLength(c, true);
        final approx = cv.approxPolyDP(c, 0.04 * peri, true);
        final isQuadLike = approx.length >= 4 && approx.length <= 6;
        approx.dispose();
        if (!isQuadLike) continue;

        final cx = rect.x + rect.width / 2.0;
        final cy = rect.y + rect.height / 2.0;

        final dx = cx - midX;
        final dy = cy - midY;
        final distFromCenter = math.sqrt(dx * dx + dy * dy);
        final score = extent * distFromCenter;

        final quadIdx = (cy < midY)
            ? (cx < midX ? 0 : 1) // TL or TR
            : (cx < midX ? 3 : 2); // BL or BR

        if (best[quadIdx] == null || score > best[quadIdx]!.$1) {
          best[quadIdx] = (score, cv.Point2f(cx, cy));
        }
      }

      if (best.any((e) => e == null)) return null;
      return best.map((e) => e!.$2).toList(growable: false);
    } finally {
      hierarchy.dispose();
      contours.dispose();
      thresh.dispose();
      blur.dispose();
    }
  }

  static bool _validateQuadGeometry(List<cv.Point2f> pts, int w, int h) {
    double dist(cv.Point2f a, cv.Point2f b) {
      final dx = a.x - b.x;
      final dy = a.y - b.y;
      return math.sqrt(dx * dx + dy * dy);
    }
    final topW = dist(pts[0], pts[1]);
    final botW = dist(pts[3], pts[2]);
    final leftH = dist(pts[0], pts[3]);
    final rightH = dist(pts[1], pts[2]);

    final minWidth = math.min(w, h) * 0.45;
    if (math.min(topW, botW) < minWidth) return false;

    final widthRatio = math.min(topW, botW) / math.max(topW, botW);
    final heightRatio = math.min(leftH, rightH) / math.max(leftH, rightH);
    return widthRatio > 0.78 && heightRatio > 0.78;
  }

  /// Reads the 3-digit Roll Number bubble grid (`000` - `999`) from `OmrSheetTemplate`.
  /// Unclear or blank columns produce `'?'` and set `needsReview = true`.
  static (String rollNo, bool needsReview) _extractRollNumber(cv.Mat binary) {
    final sampleHalfPx =
        (OmrSheetTemplate.rollSampleRadiusMm * OmrSheetTemplate.pxPerMm)
            .round();
    final roiSize = sampleHalfPx * 2;
    final buf = StringBuffer();
    bool needsReview = false;

    for (int col = 0; col < OmrSheetTemplate.rollDigits; col++) {
      final scores = <({int digit, double fill})>[];
      for (int digit = 0; digit <= 9; digit++) {
        final (xMm, yMm) = OmrSheetTemplate.rollBubbleCenterMm(col, digit);
        final cx = (xMm * OmrSheetTemplate.pxPerMm).round();
        final cy = (yMm * OmrSheetTemplate.pxPerMm).round();

        final roiRect = cv.Rect(
          (cx - sampleHalfPx).clamp(0, binary.cols - roiSize),
          (cy - sampleHalfPx).clamp(0, binary.rows - roiSize),
          roiSize,
          roiSize,
        );
        final roi = binary.region(roiRect);
        final filledPixels = cv.countNonZero(roi);
        roi.dispose();
        scores.add((digit: digit, fill: filledPixels / (roiSize * roiSize)));
      }

      scores.sort((a, b) => b.fill.compareTo(a.fill));
      final best = scores[0];
      final second = scores[1];
      if (best.fill >= _minRollFill && (best.fill - second.fill) >= _minRollGap) {
        buf.write(best.digit);
      } else {
        buf.write('?');
        needsReview = true;
      }
    }

    final raw = buf.toString();
    // If all 3 columns were blank (e.g. sheet didn't bubble roll no), return empty string
    if (raw == '???') return ('', true);
    return (raw, needsReview);
  }

  /// Extracts all 100 questions using the exact mm coordinates in `OmrSheetTemplate`.
  static List<QuestionRead> _extract100Bubbles(cv.Mat binary) {
    final results = <QuestionRead>[];
    final sampleHalfPx =
        (OmrSheetTemplate.sampleRadiusMm * OmrSheetTemplate.pxPerMm).round();
    final roiSize = sampleHalfPx * 2;

    for (int qNum = 1; qNum <= OmrSheetTemplate.totalQuestions; qNum++) {
      final fillRatios = <String, double>{};

      for (int optIdx = 0; optIdx < 4; optIdx++) {
        final (xMm, yMm) = OmrSheetTemplate.bubbleCenterMm(qNum, optIdx);
        final cx = (xMm * OmrSheetTemplate.pxPerMm).round();
        final cy = (yMm * OmrSheetTemplate.pxPerMm).round();

        final roiRect = cv.Rect(
          (cx - sampleHalfPx).clamp(0, binary.cols - roiSize),
          (cy - sampleHalfPx).clamp(0, binary.rows - roiSize),
          roiSize,
          roiSize,
        );

        final roi = binary.region(roiRect);
        final filledPixels = cv.countNonZero(roi);
        roi.dispose();

        fillRatios[OmrSheetTemplate.options[optIdx]] =
            filledPixels / (roiSize * roiSize);
      }

      results.add(_classifyQuestion(qNum, fillRatios));
    }

    return results;
  }

  static QuestionRead _classifyQuestion(
    int qNum,
    Map<String, double> fillRatios,
  ) {
    final sorted = fillRatios.entries.toList()
      ..sort((a, b) => b.value.compareTo(a.value));

    final best = sorted[0];
    final second = sorted[1];
    final gap = best.value - second.value;

    if (best.value < _minMarkFill) {
      return QuestionRead(
        questionNumber: qNum,
        detectedOption: null,
        status: BubbleStatus.blank,
        confidence: (1.0 - best.value / _minMarkFill).clamp(0.0, 1.0),
        fillRatios: fillRatios,
      );
    }

    if (second.value >= _minMarkFill && gap < _minContrastGap) {
      return QuestionRead(
        questionNumber: qNum,
        detectedOption: null,
        status: BubbleStatus.multipleOrUnclear,
        confidence: (gap / _minContrastGap).clamp(0.0, 1.0),
        fillRatios: fillRatios,
      );
    }

    final confidence = ((best.value * 0.5) + (gap * 1.2)).clamp(0.0, 1.0);
    return QuestionRead(
      questionNumber: qNum,
      detectedOption: best.key,
      status: BubbleStatus.marked,
      confidence: confidence,
      fillRatios: fillRatios,
    );
  }

  static Uint8List _stripStride(
    Uint8List src,
    int rowBytes,
    int stride,
    int height,
  ) {
    if (stride == rowBytes) return src;
    final out = Uint8List(rowBytes * height);
    for (int y = 0; y < height; y++) {
      out.setRange(y * rowBytes, (y + 1) * rowBytes, src, y * stride);
    }
    return out;
  }
}
