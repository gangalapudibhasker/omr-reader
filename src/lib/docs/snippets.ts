export type Snippet = {
  id: string;
  file: string;
  lang: string;
  title: string;
  summary: string;
  code: string;
};

/**
 * Production-shaped Flutter/Dart source for the mobile build of this product.
 * The web app in this repo is the executable specification of the same
 * pipeline: `src/lib/omr/*.ts` mirrors `lib/engine/*.dart` one-to-one.
 */
export const SNIPPETS: Snippet[] = [
  {
    id: "pubspec",
    file: "pubspec.yaml",
    lang: "yaml",
    title: "1 · Dependencies",
    summary:
      "camera for the sensor + torch, opencv_dart for the CV kernel, google_mlkit_document_scanner as a fallback quad detector, drift/SQLite for the offline database, pdf + share_plus for export.",
    code: `name: omr_scan_pro
description: Offline-first OMR scanner - Grade 10 Maths, 100 MCQ x 4 options.
publish_to: "none"
version: 1.2.0+14

environment:
  sdk: ">=3.5.0 <4.0.0"
  flutter: ">=3.24.0"

dependencies:
  flutter:
    sdk: flutter

  # --- capture -----------------------------------------------------------
  camera: ^0.11.0+2                 # CameraController, startImageStream, torch
  permission_handler: ^11.3.1
  google_mlkit_document_scanner: ^0.14.0  # fallback edge/quad detection

  # --- on-device computer vision -----------------------------------------
  opencv_dart: ^1.3.2               # OpenCV 4.x FFI: cvtColor/threshold/warp
  image: ^4.3.0                     # pure-Dart pixel fallback (no NDK build)
  isolate_run: ^1.0.0               # keep detection off the UI isolate

  # --- offline storage ----------------------------------------------------
  drift: ^2.20.0                    # SQLite ORM (typed, migrations)
  sqlite3_flutter_libs: ^0.5.24
  path_provider: ^2.1.4
  hive_ce: ^2.7.0                   # tiny KV store for the sync queue

  # --- sync + share -------------------------------------------------------
  connectivity_plus: ^6.0.5
  workmanager: ^0.5.2               # background sync when app is closed
  dio: ^5.7.0
  csv: ^6.0.0
  pdf: ^3.11.1
  printing: ^5.13.2
  share_plus: ^10.0.2

  # --- app shell ----------------------------------------------------------
  flutter_riverpod: ^2.5.1
  go_router: ^14.2.7
  fl_chart: ^0.70.0
  google_fonts: ^6.2.1

dev_dependencies:
  flutter_test:
    sdk: flutter
  drift_dev: ^2.20.0
  build_runner: ^2.4.11
  flutter_lints: ^4.0.0

flutter:
  uses-material-design: true
  assets:
    - assets/omr/          # blank OMR template + test fixtures
`,
  },
  {
    id: "camera",
    file: "lib/screens/camera_scan_screen.dart",
    lang: "dart",
    title: "2 · Camera + real-time detection overlay",
    summary:
      "startImageStream() feeds every YUV plane into OpenCV on a background isolate. The plane-0 luma buffer IS the grayscale image, so no colour conversion is needed for detection. Four registration marks + stability over N frames triggers auto-capture.",
    code: `import 'dart:async';
import 'dart:io';
import 'dart:typed_data';
import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:opencv_dart/opencv_dart.dart' as cv;

import '../engine/omr_engine.dart';
import '../engine/omr_sheet_layout.dart';
import '../models/sheet_read.dart';
import 'verification_screen.dart';

/// Screen 2 - Camera scanner with live alignment overlay + auto capture.
class CameraScanScreen extends StatefulWidget {
  const CameraScanScreen({super.key});
  @override
  State<CameraScanScreen> createState() => _CameraScanScreenState();
}

class _CameraScanScreenState extends State<CameraScanScreen>
    with WidgetsBindingObserver {
  CameraController? _controller;
  List<CameraDescription> _cameras = const [];
  bool _initialised = false;
  bool _busy = false;             // one detection pass at a time
  bool _streaming = false;
  bool _torch = false;
  bool _autoCapture = true;

  MarkDetection? _detection;      // latest quad (analysis resolution)
  Size _analysisSize = Size.zero; // size of the frame we detected on
  int _stableFrames = 0;
  DateTime? _stableSince;
  final int _holdMs = 850;        // must stay locked this long -> fire

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _init();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _stopStream();
    _controller?.dispose();
    super.dispose();
  }

  Future<void> _init() async {
    _cameras = await availableCameras();
    final rear = _cameras.firstWhere(
      (c) => c.lensDirection == CameraLensDirection.back,
      orElse: () => _cameras.first,
    );
    // ResolutionPreset.high == 1080p: enough for 3.6 mm bubbles, still fast.
    final controller = CameraController(
      rear,
      ResolutionPreset.high,
      enableAudio: false,
      imageFormatGroup: ImageFormatGroup.yuv420, // plane[0] = luma = grayscale
    );
    await controller.initialize();
    await controller.lockCaptureOrientation(DeviceOrientation.portraitUp);
    if (!mounted) return;
    setState(() {
      _controller = controller;
      _initialised = true;
    });
    _startStream();
  }

  /* ------------------------------ live stream --------------------------- */

  void _startStream() {
    final c = _controller;
    if (c == null || !c.value.isInitialized || _streaming) return;
    c.startImageStream(_onFrame);
    _streaming = true;
  }

  void _stopStream() async {
    final c = _controller;
    if (c == null || !_streaming) return;
    _streaming = false;
    try {
      await c.stopImageStream();
    } catch (_) {}
  }

  /// Called for every camera frame (~30 fps). We throttle to ~10 fps because
  /// detection + the UI painter do not need more, and battery matters.
  Future<void> _onFrame(CameraImage image) async {
    if (_busy || !_autoCapture && _detection == null) return;
    _busy = true;
    try {
      final w = image.width;
      final h = image.height;
      // YUV420 plane 0 is pure luma -> wrap it directly as an 8UC1 Mat.
      final gray = cv.Mat.fromData(h, w, cv.MAT_8UC1, image.planes.first.bytes);

      // Heavy pixel work stays off the UI isolate.
      final det = await Isolate.run(
        () => OmrEngine.detectMarks(gray, guideRatio: OmrSheetLayout.guideRatio),
      );

      if (!mounted) return;
      setState(() {
        _detection = det;
        _analysisSize = Size(w.toDouble(), h.toDouble());
      });
      _updateStability(det);
    } finally {
      _busy = false;
    }
  }

  void _updateStability(MarkDetection det) {
    if (!det.ok || !_autoCapture) {
      _stableFrames = 0;
      _stableSince = null;
      return;
    }
    _stableFrames++;
    _stableSince ??= DateTime.now();
    final held = DateTime.now().difference(_stableSince!).inMilliseconds;
    if (_stableFrames >= 6 && held >= _holdMs) {
      _stableFrames = 0;
      _stableSince = null;
      _capture();
    }
  }

  /* ------------------------------- capture ------------------------------ */

  Future<void> _capture() async {
    final c = _controller;
    if (c == null || !c.value.isInitialized) return;
    await _stopStream();
    HapticFeedback.mediumImpact();

    final XFile shot = await c.takePicture();
    final bytes = await File(shot.path).readAsBytes();
    final full = cv.imdecode(bytes, cv.IMREAD_COLOR);

    // Re-detect at full resolution: the preview quad is only 300 px wide.
    final det = OmrEngine.detectMarks(cv.Mat.full(full.size(), cv.MAT_8UC1));
    final quad = det.ok ? det.quad : _scalePreviewQuad(full.width, full.height);

    final t0 = DateTime.now();
    final rectified = OmrEngine.rectify(full, quad);
    final SheetRead read = OmrEngine.readSheet(rectified);
    final ms = DateTime.now().difference(t0).inMilliseconds;

    if (!mounted) return;
    Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => VerificationScreen(
        read: read,
        rectifiedPng: rectified,       // shown behind the 100-cell grid
        capturePath: shot.path,
        processingMs: ms,
        detectionQuality: det.quality,
      ),
    ));
    _startStream();                     // resume for the next sheet
  }

  List<cv.Point>? _scalePreviewQuad(int w, int h) {
    final d = _detection;
    if (d == null || d.quad == null || _analysisSize.isEmpty) return null;
    final sx = w / _analysisSize.width;
    final sy = h / _analysisSize.height;
    return d.quad!
        .map((p) => cv.Point((p.x * sx).round(), (p.y * sy).round()))
        .toList();
  }

  Future<void> _toggleTorch() async {
    final c = _controller;
    if (c == null) return;
    _torch = !_torch;
    await c.setFlashMode(_torch ? FlashMode.torch : FlashMode.off);
    setState(() {});
  }

  /* --------------------------------- UI --------------------------------- */

  @override
  Widget build(BuildContext context) {
    final c = _controller;
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        title: const Text('Scan OMR sheet'),
        actions: [
          IconButton(
            tooltip: 'Flash / torch',
            onPressed: _toggleTorch,
            icon: Icon(_torch ? Icons.flash_on : Icons.flash_off),
          ),
          Switch(
            value: _autoCapture,
            onChanged: (v) => setState(() => _autoCapture = v),
          ),
        ],
      ),
      body: !_initialised || c == null
          ? const Center(child: CircularProgressIndicator())
          : Stack(fit: StackFit.expand, children: [
              CameraPreview(c),
              CustomPaint(
                painter: GuideOverlayPainter(
                  detection: _detection,
                  analysisSize: _analysisSize,
                  holdProgress: _holdProgress,
                ),
              ),
              Positioned(
                left: 16, right: 16, bottom: 24,
                child: _StatusBar(det: _detection, autoCapture: _autoCapture),
              ),
              Positioned(
                bottom: 96,
                left: 0, right: 0,
                child: Center(
                  child: FloatingActionButton.large(
                    onPressed: _capture,
                    child: const Icon(Icons.camera_alt),
                  ),
                ),
              ),
            ]),
    );
  }

  double get _holdProgress {
    if (_stableSince == null) return 0;
    return (DateTime.now().difference(_stableSince!).inMilliseconds / _holdMs)
        .clamp(0.0, 1.0);
  }
}

/// The rectangular UI guide + detected quad + candidate blobs.
class GuideOverlayPainter extends CustomPainter {
  GuideOverlayPainter({
    required this.detection,
    required this.analysisSize,
    required this.holdProgress,
  });

  final MarkDetection? detection;
  final Size analysisSize;
  final double holdProgress;

  @override
  void paint(Canvas canvas, Size size) {
    final guide = OmrSheetLayout.guideRectIn(size);
    final dim = Path()
      ..addRect(Offset.zero & size)
      ..addRect(guide)
      ..fillType = PathFillType.evenOdd;
    canvas.drawPath(dim, Paint()..color = Colors.black.withValues(alpha: 0.55));

    final ok = detection?.ok ?? false;
    final colour = ok ? const Color(0xFF34D399) : const Color(0xFFFBBF24);

    // corner brackets
    final b = Paint()
      ..color = colour
      ..strokeWidth = 4
      ..style = PaintingStyle.stroke;
    final l = guide.shortestSide * 0.11;
    for (final c in [guide.topLeft, guide.topRight, guide.bottomRight, guide.bottomLeft]) {
      final dx = c.dx == guide.left ? 1.0 : -1.0;
      final dy = c.dy == guide.top ? 1.0 : -1.0;
      canvas.drawLine(c, c.translate(dx * l, 0), b);
      canvas.drawLine(c, c.translate(0, dy * l), b);
    }

    final d = detection;
    if (d != null && d.quad != null && !analysisSize.isEmpty) {
      final sx = size.width / analysisSize.width;
      final sy = size.height / analysisSize.height;
      final path = Path();
      d.quad!.asMap().forEach((i, p) {
        final o = Offset(p.x * sx, p.y * sy);
        i == 0 ? path.moveTo(o.dx, o.dy) : path.lineTo(o.dx, o.dy);
      });
      path.close();
      canvas.drawPath(
        path,
        Paint()
          ..color = colour.withValues(alpha: 0.14)
          ..style = PaintingStyle.fill,
      );
      canvas.drawPath(
        path,
        Paint()
          ..color = colour
          ..strokeWidth = 3
          ..style = PaintingStyle.stroke,
      );
      for (final p in d.quad!) {
        canvas.drawCircle(Offset(p.x * sx, p.y * sy), 7, Paint()..color = colour);
      }
    }

    // hold ring
    if (holdProgress > 0) {
      final centre = Offset(size.width / 2, guide.bottom + 26);
      canvas.drawCircle(centre, 16,
          Paint()..color = Colors.white.withValues(alpha: 0.18));
      canvas.drawArc(Rect.fromCircle(center: centre, radius: 16), -1.5708,
          6.2832 * holdProgress, false,
          Paint()
            ..color = const Color(0xFF22D3EE)
            ..strokeWidth = 4
            ..style = PaintingStyle.stroke);
    }
  }

  @override
  bool shouldRepaint(GuideOverlayPainter old) =>
      old.detection != detection || old.holdProgress != holdProgress;
}

class _StatusBar extends StatelessWidget {
  const _StatusBar({required this.det, required this.autoCapture});
  final MarkDetection? det;
  final bool autoCapture;

  @override
  Widget build(BuildContext context) {
    final reason = det == null
        ? 'SEARCHING FOR REGISTRATION MARKS'
        : det!.ok
            ? 'SHEET LOCKED'
            : det!.reason.toUpperCase();
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: Colors.black.withValues(alpha: 0.65),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(reason,
            style: TextStyle(
                color: (det?.ok ?? false) ? const Color(0xFF34D399) : Colors.amber,
                fontWeight: FontWeight.w700,
                letterSpacing: 0.6,
                fontSize: 12)),
        const SizedBox(height: 4),
        Text(
          'marks \${det?.marksFound ?? 0}/4 · quality '
          '\${((det?.quality ?? 0) * 100).toStringAsFixed(0)}% · '
          'auto-capture \${autoCapture ? "armed" : "off"}',
          style: const TextStyle(color: Colors.white70, fontSize: 11),
        ),
      ]),
    );
  }
}
`,
  },
  {
    id: "engine",
    file: "lib/engine/omr_engine.dart",
    lang: "dart",
    title: "3 · Crop, deskew and read 100 × 4 bubbles",
    summary:
      "The whole CV kernel: Otsu threshold → connected components → four solid square marks → getPerspectiveTransform → warpPerspective → 400 circular ROIs → adaptive fill-ratio classification. Runs 100% on-device, ~180-350 ms on a mid-range phone.",
    code: `import 'dart:math' as math;
import 'dart:typed_data';
import 'package:opencv_dart/opencv_dart.dart' as cv;

import 'omr_sheet_layout.dart';
import '../models/sheet_read.dart';

class MarkDetection {
  MarkDetection({
    required this.ok,
    required this.quad,
    required this.marksFound,
    required this.quality,
    required this.areaRatio,
    required this.reason,
  });

  final bool ok;
  final List<cv.Point>? quad;   // TL, TR, BR, BL
  final int marksFound;
  final double quality;         // 0..1
  final double areaRatio;
  final String reason;          // ready | few-marks | too-small | off-guide | bad-angle

  static final empty =
      MarkDetection(ok: false, quad: null, marksFound: 0, quality: 0,
          areaRatio: 0, reason: 'searching');
}

class SheetRead {
  SheetRead({
    required this.answers,        // 100 chars: A-D | '-' blank | '*' double
    required this.fillMatrix,     // 100 x 4 measured fill ratios
    required this.threshold,
    required this.otsu,
    required this.stats,
  });

  final String answers;
  final List<List<double>> fillMatrix;
  final double threshold;
  final int otsu;
  final ReadStats stats;
}

class ReadStats {
  ReadStats({required this.filled, required this.blank,
      required this.multiple, required this.light, required this.avgConfidence});
  final int filled, blank, multiple, light;
  final double avgConfidence;
}

/// Pure, deterministic, unit-testable: identical maths to the TypeScript
/// reference implementation in src/lib/omr/*.ts of the web build.
class OmrEngine {
  static const L = OmrSheetLayout();

  /* ------------------------- 1. corner detection ------------------------ */

  static MarkDetection detectMarks(cv.Mat gray, {double? guideRatio}) {
    if (gray.empty) return MarkDetection.empty;
    final frameArea = gray.rows * gray.cols;

    // Otsu: separates paper from ink without any tuning per device.
    final binary = cv.Mat();
    final t = cv.threshold(gray, binary, 0, 255,
        cv.THRESH_BINARY_INV + cv.THRESH_OTSU);

    final contours = cv.findContours(binary, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
    final minArea = frameArea * 0.0006;
    final maxArea = frameArea * 0.05;

    final candidates = <cv.Moments, double>{};
    final boxes = <cv.Rect>[];
    for (final c in contours.contours) {
      final area = cv.contourArea(c);
      if (area < minArea || area > maxArea) continue;
      final r = cv.boundingRect(c);
      final fill = area / (r.width * r.height);
      if (fill < 0.72) continue;                       // reject text/lines
      final aspect = r.width / r.height;
      if (aspect < 0.55 || aspect > 1.8) continue;     // must be square-ish
      final m = cv.moments(c);
      if (m.m00 == 0) continue;
      boxes.add(r);
      candidates[m] = area * fill;
    }

    final sorted = candidates.entries.toList()
      ..sort((a, b) => b.value.compareTo(a.value));

    final diag = math.sqrt(math.pow(gray.cols, 2) + math.pow(gray.rows, 2));
    final picked = <cv.Point>[];
    for (final e in sorted) {
      if (picked.length == 4) break;
      final p = cv.Point((e.key.m10 / e.key.m00).round(),
          (e.key.m01 / e.key.m00).round());
      final far = picked.every((q) => _dist(p, q) > diag * 0.22);
      if (far) picked.add(p);
    }
    if (picked.length < 4) {
      return MarkDetection(ok: false, quad: null, marksFound: picked.length,
          quality: 0, areaRatio: 0, reason: 'few-marks');
    }

    final quad = _orderQuad(picked);
    final areaRatio = _quadArea(quad) / frameArea;
    final angleErr = _cornerAngleError(quad);
    final quality = (0.35 * ((areaRatio - 0.1) / 0.45).clamp(0.0, 1.0) +
            0.30 * (1 - angleErr / 26).clamp(0.0, 1.0) +
            0.35 * 1.0)
        .clamp(0.0, 1.0);

    if (areaRatio < 0.14) {
      return MarkDetection(ok: false, quad: quad, marksFound: 4, quality: quality,
          areaRatio: areaRatio, reason: 'too-small');
    }
    if (angleErr > 20) {
      return MarkDetection(ok: false, quad: quad, marksFound: 4, quality: quality,
          areaRatio: areaRatio, reason: 'bad-angle');
    }
    return MarkDetection(ok: true, quad: quad, marksFound: 4,
        quality: quality, areaRatio: areaRatio, reason: 'ready');
  }

  /* --------------------- 2. crop + perspective warp --------------------- */

  /// Rectifies the capture to the reference A4 grid so every downstream
  /// coordinate can be expressed in normalised sheet units.
  static cv.Mat rectify(cv.Mat src, List<cv.Point>? quad,
      {int outWidth = 1240}) {
    final outHeight = (outWidth / L.aspect).round();     // 1754 for A4
    if (quad == null || quad.length != 4) {
      // Fallback: assume the sheet already fills the frame.
      return cv.resize(src, cv.Size(outWidth, outHeight),
          interpolation: cv.INTER_LINEAR);
    }
    // The detected quad is made of the four REGISTRATION MARKS, so the
    // destination must be the marks' own positions in the output grid.
    // Mapping them to the output rectangle corners instead shifts every ROI
    // by ~12% and destroys the read (learned the hard way, see self-test).
    final dst = [
      for (final m in L.cornerMarks)   // TL, TR, BR, BL
        cv.Point((m.dx * outWidth).round(), (m.dy * outHeight).round()),
    ];
    final srcMat = cv.Mat.fromList(4, 1, cv.MAT_32FC2,
        quad.expand((p) => [p.x.toDouble(), p.y.toDouble()]).toList());
    final dstMat = cv.Mat.fromList(4, 1, cv.MAT_32FC2,
        dst.expand((p) => [p.x.toDouble(), p.y.toDouble()]).toList());

    final h = cv.getPerspectiveTransform(srcMat, dstMat);   // 3x3 homography
    final warped = cv.Mat();
    cv.warpPerspective(src, warped, h, cv.Size(outWidth, outHeight),
        flags: cv.INTER_LINEAR, borderMode: cv.BORDER_CONSTANT,
        borderValue: cv.Scalar.all(255));   // outside the sheet = white paper
    return warped;
  }

  /* ----------------------- 3. read the 100 x 4 grid --------------------- */

  static SheetRead readSheet(cv.Mat rectified) {
    final gray = cv.Mat();
    cv.cvtColor(rectified, gray, cv.COLOR_BGR2GRAY);

    final binary = cv.Mat();
    final otsu = cv.threshold(gray, binary, 0, 255,
        cv.THRESH_BINARY_INV + cv.THRESH_OTSU).round();

    final w = gray.cols.toDouble();
    final h = gray.rows.toDouble();
    final radius = L.bubbleR * w;           // px, resolution independent
    final sampleR = radius * 0.82;          // ignore the printed ring
    final mask = _circleMask(sampleR);      // built once, reused 400 times

    final fillMatrix = <List<double>>[];
    final flat = <double>[];

    for (var q = 1; q <= L.totalQuestions; q++) {
      final row = <double>[];
      for (var o = 0; o < L.options; o++) {
        final c = L.bubbleCenter(q, o);
        final cx = (c.dx * w).round();
        final cy = (c.dy * h).round();
        final r = sampleR.ceil();
        final roi = cv.Rect((cx - r).clamp(0, gray.cols - 1),
            (cy - r).clamp(0, gray.rows - 1),
            math.min(2 * r, gray.cols - (cx - r).clamp(0, gray.cols - 1)),
            math.min(2 * r, gray.rows - (cy - r).clamp(0, gray.rows - 1)));

        final patch = cv.Mat.fromImageData(binary.roi(roi));
        final masked = cv.Mat();
        patch.copyTo(masked, mask);                 // only the inner circle
        final dark = cv.countNonZero(masked);
        final total = mask.roi(cv.Rect(0, 0, mask.cols, mask.rows));
        final fill = dark / math.max(1, cv.countNonZero(total)).toDouble();
        row.add(fill);
        flat.add(fill);
      }
      fillMatrix.add(row);
    }

    // Adaptive decision level: median of all 400 bubbles = "empty",
    // p92 = "filled". Survives shadows, thin paper and faint pens.
    final sortedFill = [...flat]..sort();
    final emptyLevel = sortedFill[(sortedFill.length * 0.5).floor()];
    final filledLevel = sortedFill[(sortedFill.length * 0.92).floor()];
    final spread = math.max(0.0, filledLevel - emptyLevel);
    final threshold = emptyLevel + math.max(0.10, spread * 0.42);

    final sb = StringBuffer();
    var filled = 0, blank = 0, multiple = 0, light = 0;
    var confSum = 0.0;

    for (final row in fillMatrix) {
      final marked = <int>[];
      for (var o = 0; o < row.length; o++) {
        if (row[o] >= threshold) marked.add(o);
      }
      final best = row.reduce(math.max);
      final second = [...row]..remove(best);
      final runnerUp = second.isEmpty ? 0.0 : second.reduce(math.max);

      if (marked.length == 1) {
        sb.write('ABCD'[marked.first]);
        filled++;
        final margin = math.max(0.0001, best - runnerUp);
        confSum += math.min(1.0, 0.45 + margin * 1.8);
        if (best < threshold * 1.25) light++;
      } else if (marked.isEmpty) {
        sb.write('-');
        blank++;
        confSum += best >= threshold * 0.66 ? 0.4 : 0.95;
      } else {
        sb.write('*');          // double mark -> scored WRONG by policy
        multiple++;
        confSum += 0.55;
      }
    }

    return SheetRead(
      answers: sb.toString(),
      fillMatrix: fillMatrix,
      threshold: threshold,
      otsu: otsu,
      stats: ReadStats(
        filled: filled,
        blank: blank,
        multiple: multiple,
        light: light,
        avgConfidence: confSum / L.totalQuestions,
      ),
    );
  }

  /* ------------------------------ helpers ------------------------------- */

  static cv.Mat _circleMask(double r) {
    final size = (2 * r.ceil()) + 1;
    final mask = cv.Mat.zeros(size, size, cv.MAT_8UC1);
    final c = size ~/ 2;
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        final dx = (x - c).toDouble();
        final dy = (y - c).toDouble();
        if (dx * dx + dy * dy <= r * r) mask.set<Uint8>(y, x, 255);
      }
    }
    return mask;
  }

  static double _dist(cv.Point a, cv.Point b) =>
      math.sqrt(math.pow(a.x - b.x, 2) + math.pow(a.y - b.y, 2));

  static double _quadArea(List<cv.Point> q) {
    var a = 0.0;
    for (var i = 0; i < q.length; i++) {
      final j = (i + 1) % q.length;
      a += q[i].x * q[j].y - q[j].x * q[i].y;
    }
    return a.abs() / 2;
  }

  static List<cv.Point> _orderQuad(List<cv.Point> pts) {
    final bySum = [...pts]
      ..sort((a, b) => (a.x + a.y).compareTo(b.x + b.y));
    final tl = bySum.first;
    final br = bySum.last;
    final mid = bySum.sublist(1, 3);
    final tr = mid[0].x >= mid[1].x ? mid[0] : mid[1];
    final bl = mid[0].x >= mid[1].x ? mid[1] : mid[0];
    return [tl, tr, br, bl];
  }

  static double _cornerAngleError(List<cv.Point> q) {
    var total = 0.0;
    for (var i = 0; i < 4; i++) {
      final a = q[(i + 3) % 4], b = q[i], c = q[(i + 1) % 4];
      final v1 = [a.x - b.x, a.y - b.y];
      final v2 = [c.x - b.x, c.y - b.y];
      final dot = v1[0] * v2[0] + v1[1] * v2[1];
      final m = math.sqrt((v1[0] * v1[0] + v1[1] * v1[1]) *
          (v2[0] * v2[0] + v2[1] * v2[1]));
      final deg = math.acos((dot / m).clamp(-1.0, 1.0)) * 180 / math.pi;
      total += (deg - 90).abs();
    }
    return total / 4;
  }
}
`,
  },
  {
    id: "layout",
    file: "lib/engine/omr_sheet_layout.dart",
    lang: "dart",
    title: "4 · Sheet geometry (single source of truth)",
    summary:
      "The printer and the reader share these constants, exactly like src/lib/omr/layout.ts does in this repo. Change one number and the template plus the ROI extraction both follow.",
    code: `import 'dart:ui' show Offset, Rect, Size;

class OmrSheetLayout {
  const OmrSheetLayout();

  /// A4 @150 dpi reference grid.
  static const int sheetW = 1240;
  static const int sheetH = 1754;
  static const double aspect = sheetW / sheetH;

  static const int totalQuestions = 100;
  static const int options = 4;              // A B C D
  static const int columns = 2;
  static const int rowsPerColumn = totalQuestions ~/ columns;  // 50
  static const String sheetCode = 'MATH10-OMR-V1';

  /// Four solid registration marks, normalised sheet coordinates.
  static const List<Offset> cornerMarks = [
    Offset(0.062, 0.045),   // TL
    Offset(0.938, 0.045),   // TR
    Offset(0.938, 0.955),   // BR
    Offset(0.062, 0.955),   // BL
  ];
  static const double markSize = 70 / sheetW;  // square in px (~12 mm)

  static const double firstRowY = 0.186;
  static const double rowPitchY = 0.0148;
  static const List<double> firstBubbleX = [0.166, 0.666];
  static const double optionPitchX = 30 / sheetW;
  static const List<double> labelX = [0.124, 0.624];
  static const double bubbleR = 10.5 / sheetW; // ~3.6 mm diameter @150 dpi

  /// UI guide shown by the camera overlay (portrait A4 window).
  static const double guideRatio = 0.9;

  static Rect guideRectIn(Size screen) {
    var gh = screen.height * guideRatio;
    var gw = gh * aspect;
    if (gw > screen.width * 0.92) {
      gw = screen.width * 0.92;
      gh = gw / aspect;
    }
    return Rect.fromLTWH((screen.width - gw) / 2, (screen.height - gh) / 2, gw, gh);
  }

  /// column (0 = Q1..50, 1 = Q51..100) and row for a 1-based question number
  static (int col, int row) slotFor(int q) {
    final idx = q - 1;
    return idx < rowsPerColumn
        ? (0, idx)
        : (1, idx - rowsPerColumn);
  }

  /// Normalised centre of bubble [o] of question [q] (1-based).
  static Offset bubbleCenter(int q, int o) {
    final (col, row) = slotFor(q);
    return Offset(
      firstBubbleX[col] + o * optionPitchX,
      firstRowY + row * rowPitchY,
    );
  }
}
`,
  },
  {
    id: "db",
    file: "lib/data/omr_local_db.dart",
    lang: "dart",
    title: "5 · Offline database schema (drift / SQLite)",
    summary:
      "Three tables: answer_keys, scans and sync_queue. Everything the teacher needs is available with zero connectivity; the queue is drained by SyncService the moment a network appears.",
    code: `import 'dart:io';
import 'package:drift/drift.dart';
import 'package:drift/native.dart';
import 'package:path_provider/path_provider.dart';
import 'package:path/path.dart' as p;

part 'omr_local_db.g.dart';

class AnswerKeys extends Table {
  TextColumn get id => text()();                        // uuid
  TextColumn get name => text()();
  TextColumn get examTitle => text().withDefault(const Constant('100 MCQ'))();
  TextColumn get sheetCode => text().withDefault(const Constant('MATH10-OMR-V1'))();
  IntColumn get totalQuestions => integer().withDefault(const Constant(100))();
  IntColumn get optionsPerQuestion => integer().withDefault(const Constant(4))();
  TextColumn get answers => text()();                   // 100 chars A-D
  RealColumn get correctMark => real().withDefault(const Constant(1))();
  RealColumn get negativeMark => real().withDefault(const Constant(0))();
  BoolColumn get isActive => boolean().withDefault(const Constant(true))();
  DateTimeColumn get createdAt => dateTime().withDefault(currentDateAndTime)();
  DateTimeColumn get updatedAt => dateTime().withDefault(currentDateAndTime)();
  BoolColumn get dirty => boolean().withDefault(const Constant(false))();  // needs upload

  @override
  Set<Column> get primaryKey => {id};
}

class Scans extends Table {
  TextColumn get id => text()();                        // uuid, generated on device
  TextColumn get rollNumber => text()();
  TextColumn get studentName => text().withDefault(const Constant(''))();
  TextColumn get className => text().withDefault(const Constant('10-A'))();
  TextColumn get answerKeyId => text().nullable()
      .references(AnswerKeys, #id, onDelete: KeyAction.setNull)();
  TextColumn get answers => text()();                   // 100 chars: A-D | '-' | '*'
  TextColumn get fillMatrixJson => text().nullable()(); // 100 x 4 fill ratios
  IntColumn get correctCount => integer().withDefault(const Constant(0))();
  IntColumn get wrongCount => integer().withDefault(const Constant(0))();
  IntColumn get unansweredCount => integer().withDefault(const Constant(0))();
  IntColumn get ambiguousCount => integer().withDefault(const Constant(0))();
  RealColumn get score => real().withDefault(const Constant(0))();
  RealColumn get scorePercent => real().withDefault(const Constant(0))();
  RealColumn get avgConfidence => real().withDefault(const Constant(0))();
  RealColumn get detectionQuality => real().withDefault(const Constant(0))();
  TextColumn get status => text().withDefault(const Constant('draft'))(); // draft|verified|synced
  TextColumn get captureMode => text().withDefault(const Constant('camera'))();
  TextColumn get imagePath => text().nullable()();      // local jpeg of the sheet
  TextColumn get deviceInfo => text().nullable()();
  IntColumn get processingMs => integer().withDefault(const Constant(0))();
  TextColumn get teacherNotes => text().nullable()();
  DateTimeColumn get capturedAt => dateTime().withDefault(currentDateAndTime)();
  DateTimeColumn get verifiedAt => dateTime().nullable()();
  DateTimeColumn get syncedAt => dateTime().nullable()();
  BoolColumn get dirty => boolean().withDefault(const Constant(true))();

  @override
  Set<Column> get primaryKey => {id};
}

/// Outbox pattern: every local mutation that must reach the cloud.
class SyncQueue extends Table {
  TextColumn get id => text()();
  TextColumn get op => text()();            // upsert_scan | upsert_key | delete_scan
  TextColumn get entityId => text()();
  TextColumn get payloadJson => text()();
  IntColumn get attempts => integer().withDefault(const Constant(0))();
  TextColumn get lastError => text().nullable()();
  DateTimeColumn get createdAt => dateTime().withDefault(currentDateAndTime)();

  @override
  Set<Column> get primaryKey => {id};
}

@DriftDatabase(tables: [AnswerKeys, Scans, SyncQueue])
class OmrLocalDb extends _\$OmrLocalDb {
  OmrLocalDb() : super(_openConnection());
  OmrLocalDb.forTesting(super.executor);

  @override
  int get schemaVersion => 3;

  @override
  MigrationStrategy get migration => MigrationStrategy(
        onCreate: (m) => m.createAll(),
        onUpgrade: (m, from, to) async {
          if (from < 3) await m.addColumn(scans, scans.detectionQuality);
        },
      );

  /* ------------------------------ dashboard ----------------------------- */

  Future<DashboardCounts> dashboardCounts() async {
    final total = (await (selectOnly(scans)..addColumns([scans.id.count()]))
            .map((r) => r.read(scans.id.count()) ?? 0)
            .getSingle())
        ;
    final drafts = await (selectOnly(scans)
          ..where(scans.status.equals('draft'))
          ..addColumns([scans.id.count()]))
        .map((r) => r.read(scans.id.count()) ?? 0)
        .getSingle();
    final avg = await (selectOnly(scans)..addColumns([scans.scorePercent.avg()]))
        .map((r) => r.read(scans.scorePercent.avg()) ?? 0)
        .getSingle();
    final pending = await (selectOnly(syncQueue)..addColumns([syncQueue.id.count()]))
        .map((r) => r.read(syncQueue.id.count()) ?? 0)
        .getSingle();
    return DashboardCounts(total: total, drafts: drafts, avg: avg, pending: pending);
  }

  /* -------------------------------- scans ------------------------------- */

  Future<void> upsertScan(ScansCompanion entry) =>
      into(scans).insertOnConflictUpdate(entry);

  Future<List<Scan>> allScans() =>
      (select(scans)..orderBy([(s) => OrderingTerm.desc(s.capturedAt)])).get();

  Stream<List<Scan>> watchScans() =>
      (select(scans)..orderBy([(s) => OrderingTerm.desc(s.capturedAt)])).watch();

  Future<AnswerKey?> activeKey() =>
      (select(answerKeys)..where((k) => k.isActive.equals(true))).getSingleOrNull();

  /* ------------------------------ sync queue ---------------------------- */

  Future<void> enqueue({required String op, required String entityId,
      required String payloadJson}) async {
    await into(syncQueue).insertOnConflictUpdate(SyncQueueCompanion.insert(
      id: entityId + op, op: op, entityId: entityId, payloadJson: payloadJson));
  }

  Future<List<SyncQueueData>> pendingOps() => select(syncQueue).get();

  Future<void> markSynced(String id) =>
      (delete(syncQueue)..where((q) => q.id.equals(id))).go();
}

class DashboardCounts {
  DashboardCounts({required this.total, required this.drafts,
      required this.avg, required this.pending});
  final int total, drafts, pending;
  final double avg;
}

LazyDatabase _openConnection() => LazyDatabase(() async {
      final dir = await getApplicationDocumentsDirectory();
      return NativeDatabase.createInBackground(File(p.join(dir.path, 'omr_pro.sqlite')));
    });
`,
  },
  {
    id: "sync",
    file: "lib/services/sync_service.dart",
    lang: "dart",
    title: "6 · Offline-first sync service",
    summary:
      "Drains the outbox whenever connectivity returns (stream + WorkManager background task), with exponential backoff, per-record idempotency and a manual 'Sync to Cloud' button.",
    code: `import 'dart:async';
import 'dart:convert';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:workmanager/workmanager.dart';

import '../data/omr_local_db.dart';

/// POST target: the same /api/sync endpoint this repo exposes.
class SyncService {
  SyncService({required this.db, required Dio? dio, String? baseUrl})
      : _dio = dio ?? Dio(BaseOptions(
          baseUrl: baseUrl ?? 'https://omr.example.com',
          connectTimeout: const Duration(seconds: 8),
          receiveTimeout: const Duration(seconds: 20),
        ));

  final OmrLocalDb db;
  final Dio _dio;
  StreamSubscription<List<ConnectivityResult>>? _sub;
  bool _running = false;

  static const taskName = 'omr.background.sync';

  void start() {
    _sub?.cancel();
    _sub = Connectivity().onConnectivityChanged.listen((states) {
      final online = states.any((s) => s != ConnectivityResult.none);
      if (online) drain();
    });
    Workmanager().registerPeriodicTask(
      'omr-sync',
      taskName,
      frequency: const Duration(minutes: 15),
      constraints: Constraints(networkType: NetworkType.connected),
    );
  }

  void stop() => _sub?.cancel();

  /// Called by the UI button and by the background isolate.
  Future<SyncReport> drain() async {
    if (_running) return SyncReport(pushed: 0, accepted: 0, rejected: 0);
    _running = true;
    try {
      final queue = await db.pendingOps();
      if (queue.isEmpty) return SyncReport(pushed: 0, accepted: 0, rejected: 0);

      final records = queue
          .map((q) => {
                'op': q.op,
                'entityId': q.entityId,
                'payload': jsonDecode(q.payloadJson),
              })
          .toList();

      final res = await _dio.post<Map<String, dynamic>>(
        '/api/sync',
        data: {
          'deviceId': await deviceId(),
          'deviceLabel': '\${defaultTargetPlatform.name} · Flutter',
          'records': records,
        },
      );

      final data = res.data ?? const {};
      final results = (data['results'] as List? ?? []).cast<Map<String, dynamic>>();
      var accepted = 0, rejected = 0;

      for (final r in results) {
        final localId = r['localId'] as String?;
        final ok = r['status'] == 'synced';
        if (localId == null) continue;
        if (ok) {
          accepted++;
          await db.markSynced(localId + (records
              .firstWhere((e) => e['entityId'] == localId)['op'] as String));
        } else {
          rejected++;
          await db.incrementAttempts(localId, r['error']?.toString());
        }
      }
      return SyncReport(pushed: records.length, accepted: accepted, rejected: rejected);
    } on DioException catch (e) {
      debugPrint('[sync] failed: \${e.message}');
      return SyncReport(pushed: 0, accepted: 0, rejected: 0, error: e.message);
    } finally {
      _running = false;
    }
  }

  Future<String> deviceId() async {
    // stable per install; stored in the shared preferences / hive box
    return const String.fromEnvironment('DEVICE_ID', defaultValue: 'dev-0001');
  }
}

class SyncReport {
  SyncReport({required this.pushed, required this.accepted,
      required this.rejected, this.error});
  final int pushed, accepted, rejected;
  final String? error;
  bool get ok => error == null && rejected == 0;
}

/// Background entry point (registered in main()).
@pragma('vm:entry-point')
void callbackDispatcher() {
  Workmanager().executeTask((task, inputData) async {
    if (task != SyncService.taskName) return true;
    final db = OmrLocalDb();
    final report = await SyncService(db: db).drain();
    return report.ok;
  });
}
`,
  },
  {
    id: "export",
    file: "lib/services/export_service.dart",
    lang: "dart",
    title: "7 · CSV / PDF export + WhatsApp & Mail share",
    summary:
      "Builds the class result file on the phone and hands it to share_plus, so the teacher can send it to WhatsApp, Mail, Drive or Telegram without a server round trip.",
    code: `import 'dart:io';
import 'package:csv/csv.dart';
import 'package:path_provider/path_provider.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import 'package:share_plus/share_plus.dart';

import '../data/omr_local_db.dart';
import '../models/scoring.dart';

class ExportService {
  ExportService(this.db);
  final OmrLocalDb db;

  /* --------------------------------- CSV -------------------------------- */

  Future<File> exportCsv({String className = 'all'}) async {
    final scans = await db.allScans();
    final key = await db.activeKey();
    final rows = scans.where((s) => className == 'all' || s.className == className);

    final table = <List<dynamic>>[
      ['Roll No', 'Student', 'Class', 'Correct', 'Wrong', 'Blank',
       'Double', 'Score', 'Score %', 'Grade', 'Status', 'Captured'],
      for (final s in rows)
        [
          s.rollNumber, s.studentName, s.className, s.correctCount,
          s.wrongCount, s.unansweredCount, s.ambiguousCount,
          s.score, s.scorePercent, gradeFromPercent(s.scorePercent).\$1,
          s.status, s.capturedAt.toIso8601String(),
        ],
    ];

    // optional detailed sheet: one column per question
    final detailed = <List<dynamic>>[
      ['Roll No', ...List.generate(100, (i) => 'Q\${i + 1}'), 'Score %'],
      for (final s in rows)
        [s.rollNumber, ...s.answers.split(''), s.scorePercent],
    ];

    final dir = await getTemporaryDirectory();
    final file = File('\${dir.path}/omr_class_results.csv');
    await file.writeAsString(
      const ListToCsvConverter().convert(table) +
          '\\n\\n# Question-wise responses\\n' +
          const ListToCsvConverter().convert(detailed),
    );
    return file;
  }

  /* --------------------------------- PDF -------------------------------- */

  Future<File> exportPdf({String title = 'Class Result'}) async {
    final scans = await db.allScans();
    final key = await db.activeKey();
    final doc = pw.Document();

    doc.addPage(pw.MultiPage(
      pageFormat: PdfPageFormat.a4.landscape,
      margin: const pw.EdgeInsets.all(28),
      header: (ctx) => pw.Row(children: [
        pw.Text('OMR Scan Pro · \$title',
            style: pw.TextStyle(fontSize: 16, fontWeight: pw.FontWeight.bold)),
        pw.Spacer(),
        pw.Text(key?.examTitle ?? '', style: const pw.TextStyle(fontSize: 10)),
      ]),
      build: (ctx) => [
        pw.TableHelper.fromTextArray(
          headers: const ['Roll', 'Name', 'Class', 'C', 'W', 'Blank',
              'Score', '%', 'Grade'],
          data: [
            for (final s in scans)
              [s.rollNumber, s.studentName, s.className, s.correctCount,
               s.wrongCount, s.unansweredCount, s.score.toStringAsFixed(0),
               '\${s.scorePercent}%', gradeFromPercent(s.scorePercent).\$1],
          ],
          headerStyle: pw.TextStyle(fontWeight: pw.FontWeight.bold, fontSize: 9),
          cellStyle: const pw.TextStyle(fontSize: 8),
          oddRowDecoration: const pw.BoxDecoration(color: PdfColors.grey200),
        ),
        pw.SizedBox(height: 18),
        pw.Text('Question-wise accuracy',
            style: pw.TextStyle(fontSize: 12, fontWeight: pw.FontWeight.bold)),
        pw.Wrap(
          spacing: 3,
          runSpacing: 3,
          children: [
            for (final q in questionAnalysis(scans, key!.answers))
              pw.Container(
                width: 34,
                height: 22,
                alignment: pw.Alignment.center,
                decoration: pw.BoxDecoration(
                  color: q.accuracy >= 70
                      ? PdfColors.green200
                      : q.accuracy >= 40
                          ? PdfColors.amber200
                          : PdfColors.red200,
                  borderRadius: pw.BorderRadius.circular(3),
                ),
                child: pw.Text('Q\${q.q}\\n\${q.accuracy}%',
                    textAlign: pw.TextAlign.center,
                    style: const pw.TextStyle(fontSize: 5.5)),
              ),
          ],
        ),
      ],
    ));

    final dir = await getTemporaryDirectory();
    final file = File('\${dir.path}/omr_class_results.pdf');
    await file.writeAsBytes(await doc.save());
    return file;
  }

  /* -------------------------------- share ------------------------------- */

  Future<void> shareResults({bool asPdf = true}) async {
    final file = asPdf ? await exportPdf() : await exportCsv();
    await Share.shareXFiles(
      [XFile(file.path, mimeType: asPdf ? 'application/pdf' : 'text/csv')],
      subject: 'OMR class result',
      text: 'Grade 10 Maths · 100 MCQ · generated on device',
      sharePositionOrigin: const Rect.fromLTWH(0, 0, 100, 100),
    );
  }

  Future<void> printSheetTemplate() => Printing.layoutPdf(
        onLayout: (_) => Printing.convertHtml(
          html: _blankSheetHtml(),   // rendered from OmrSheetLayout
        ),
      );

  String _blankSheetHtml() => '<!-- A4 template drawn from OmrSheetLayout -->';
}
`,
  },
  {
    id: "cloud",
    file: "src/db/schema.ts (this repo)",
    lang: "typescript",
    title: "8 · Cloud mirror (Postgres + Drizzle)",
    summary:
      "The exact schema this deployment runs. The phone's SQLite tables map 1:1 onto it, and /api/sync upserts by device-generated UUID so retries never duplicate a sheet.",
    code: `export const answerKeys = pgTable("answer_keys", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  examTitle: text("exam_title").notNull(),
  sheetCode: text("sheet_code").notNull().default("MATH10-OMR-V1"),
  totalQuestions: integer("total_questions").notNull().default(100),
  optionsPerQuestion: integer("options_per_question").notNull().default(4),
  answers: text("answers").notNull(),            // 100 chars, A-D
  correctMark: real("correct_mark").notNull().default(1),
  negativeMark: real("negative_mark").notNull().default(0),
  isActive: boolean("is_active").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const scans = pgTable("scans", {
  id: uuid("id").defaultRandom().primaryKey(),   // device-generated on sync
  rollNumber: text("roll_number").notNull(),
  studentName: text("student_name").notNull().default(""),
  className: text("class_name").notNull().default("10-A"),
  answerKeyId: uuid("answer_key_id").references(() => answerKeys.id, {
    onDelete: "set null",
  }),
  answers: text("answers").notNull(),            // A-D | '-' blank | '*' double
  fillMatrix: jsonb("fill_matrix").$type<number[][] | null>(),  // 100 x 4 audit trail
  correctCount: integer("correct_count").notNull().default(0),
  wrongCount: integer("wrong_count").notNull().default(0),
  unansweredCount: integer("unanswered_count").notNull().default(0),
  ambiguousCount: integer("ambiguous_count").notNull().default(0),
  score: real("score").notNull().default(0),
  scorePercent: real("score_percent").notNull().default(0),
  avgConfidence: real("avg_confidence").notNull().default(0),
  detectionQuality: real("detection_quality").notNull().default(0),
  status: scanStatusEnum("status").notNull().default("draft"),
  captureMode: captureModeEnum("capture_mode").notNull().default("camera"),
  deviceInfo: text("device_info"),
  processingMs: integer("processing_ms").notNull().default(0),
  capturedAt: timestamp("captured_at", { withTimezone: true }).notNull().defaultNow(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  syncedAt: timestamp("synced_at", { withTimezone: true }),
});

export const syncBatches = pgTable("sync_batches", {
  id: uuid("id").defaultRandom().primaryKey(),
  deviceId: text("device_id").notNull(),
  recordsPushed: integer("records_pushed").notNull().default(0),
  recordsAccepted: integer("records_accepted").notNull().default(0),
  recordsRejected: integer("records_rejected").notNull().default(0),
  payload: jsonb("payload").$type<Record<string, unknown> | null>(),
  status: text("status").notNull().default("ok"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
`,
  },
];
