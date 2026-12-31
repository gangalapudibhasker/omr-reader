import 'dart:async';
import 'dart:io';
import 'package:camera/camera.dart';
import 'package:flutter/material.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:uuid/uuid.dart';
import '../core/omr_sheet_template.dart';
import '../core/theme.dart';
import '../models/omr_models.dart';
import '../providers/omr_providers.dart';
import '../services/name_ocr_service.dart';
import '../services/omr_processor.dart';
import 'batch_review_screen.dart';
import 'verification_screen.dart';

enum ScanPurpose { studentSheet, masterKey }

/// ---------------------------------------------------------------------------
/// Background-isolate entry points.
///
/// These MUST stay top-level functions. Writing `Isolate.run(() => ...)` inside
/// an instance method of `_ScannerScreenState` makes the closure capture `this`,
/// which holds the CameraController and its open Futures — an object that cannot
/// cross an isolate boundary. That crashed every capture with
///   "Illegal argument in isolate message: object is unsendable - _Future"
/// `compute()` sends the argument through a SendPort instead, so only plain
/// sendable data (strings, ints, lists, maps) ever crosses.
/// ---------------------------------------------------------------------------

/// Message payload for [processSheetIsolate].
Map<String, String?> sheetIsolateArgs({
  required String inputPath,
  required String warpedOutputPath,
  String? nameCropOutputPath,
}) =>
    {
      'input': inputPath,
      'warped': warpedOutputPath,
      'name': nameCropOutputPath,
    };

/// Deskew + roll-number + 100-bubble extraction, off the UI isolate.
OmrScanOutput? processSheetIsolate(Map<String, String?> args) =>
    OmrProcessor.processCapturedImage(
      inputPath: args['input']!,
      warpedOutputPath: args['warped']!,
      nameCropOutputPath: args['name'],
    );

/// Live 4-corner fiducial detection on one camera frame.
FrameDetectionResult detectCornersIsolate(FramePayload payload) =>
    OmrProcessor.detectCornersFromFrame(payload);

/// Screen 2: Live Camera Scanner with real-time 4-corner fiducial overlay,
/// flash toggle, auto-capture, and Continuous Batch Mode for 100-150 sheets!
class ScannerScreen extends ConsumerStatefulWidget {
  const ScannerScreen({
    super.key,
    required this.exam,
    this.purpose = ScanPurpose.studentSheet,
  });

  final Exam exam;
  final ScanPurpose purpose;

  @override
  ConsumerState<ScannerScreen> createState() => _ScannerScreenState();
}

class _ScannerScreenState extends ConsumerState<ScannerScreen> {
  static const int _requiredStableFrames = 4;
  static const _uuid = Uuid();

  CameraController? _controller;
  bool _isProcessingFrame = false;
  bool _isCapturing = false;
  bool _inCooldown = false;
  bool _torchOn = false;
  late bool _batchMode;
  int _stableFrames = 0;
  int _sensorOrientation = 90;
  List<Offset>? _detectedCorners;
  String _hint = 'Align all 4 black corner squares inside the frame';

  /// Stored with every scan. When several phones scan the same class and the
  /// results are merged in the Google Sheet, this is what tells the teacher
  /// which phone produced which sheet.
  late final String _deviceLabel = '${Platform.operatingSystem} ${Platform.operatingSystemVersion.split(' ').first}';

  // Continuous Batch Session state (saved locally as drafts immediately so zero sheets are lost)
  final List<ScanResult> _batchScans = [];
  final Set<String> _batchRollNos = {};
  Map<int, String> _answerKey = {};
  String? _lastBatchBanner;
  bool _lastBannerIsWarning = false;
  Timer? _bannerTimer;

  @override
  void initState() {
    super.initState();
    _batchMode = widget.purpose == ScanPurpose.studentSheet;
    _initCamera();
    if (widget.purpose == ScanPurpose.studentSheet) {
      _loadAnswerKey();
    }
  }

  Future<void> _loadAnswerKey() async {
    final key = await ref.read(omrRepositoryProvider).getAnswerKey(widget.exam.id);
    if (mounted) _answerKey = key;
  }

  Future<void> _initCamera() async {
    final cameras = await availableCameras();
    final back = cameras.firstWhere(
      (c) => c.lensDirection == CameraLensDirection.back,
      orElse: () => cameras.first,
    );
    _sensorOrientation = back.sensorOrientation;

    final controller = CameraController(
      back,
      ResolutionPreset.high,
      enableAudio: false,
      imageFormatGroup: Platform.isAndroid
          ? ImageFormatGroup.yuv420
          : ImageFormatGroup.bgra8888,
    );

    await controller.initialize();
    await controller.setFocusMode(FocusMode.auto);
    // No auto-flash (glare hides marks) and keep captures in portrait.
    await controller.setFlashMode(FlashMode.off);
    await controller.lockCaptureOrientation(DeviceOrientation.portraitUp);
    await controller.startImageStream(_onCameraFrame);

    if (!mounted) return;
    setState(() => _controller = controller);
  }

  void _showBatchBanner(String text, {bool isWarning = false}) {
    _bannerTimer?.cancel();
    setState(() {
      _lastBatchBanner = text;
      _lastBannerIsWarning = isWarning;
    });
    _bannerTimer = Timer(const Duration(seconds: 3), () {
      if (mounted) setState(() => _lastBatchBanner = null);
    });
  }

  Future<void> _onCameraFrame(CameraImage image) async {
    if (_isProcessingFrame || _isCapturing || _inCooldown || !mounted) return;
    _isProcessingFrame = true;

    try {
      final plane = image.planes.first;
      final payload = FramePayload(
        bytes: Uint8List.fromList(plane.bytes),
        width: image.width,
        height: image.height,
        bytesPerRow: plane.bytesPerRow,
        isBgra: Platform.isIOS,
      );

      final result = await compute(detectCornersIsolate, payload);

      if (!mounted) return;
      if (result.aligned && result.normalizedCorners != null) {
        _stableFrames++;
        setState(() {
          _detectedCorners = result.normalizedCorners;
          _hint = _stableFrames >= _requiredStableFrames
              ? 'Capturing...'
              : 'Hold steady ($_stableFrames/$_requiredStableFrames)';
        });

        if (_stableFrames >= _requiredStableFrames) {
          await _captureAndProcess();
        }
      } else {
        _stableFrames = 0;
        setState(() {
          _detectedCorners = result.normalizedCorners;
          _hint = result.message;
        });
      }
    } finally {
      _isProcessingFrame = false;
    }
  }

  Future<void> _resumeAfterCooldown({required Duration delay}) async {
    final controller = _controller;
    if (!mounted || controller == null) return;
    _isCapturing = false;
    _stableFrames = 0;
    _inCooldown = true;
    setState(() => _hint = 'Swap sheet -> ready for next...');
    await controller.startImageStream(_onCameraFrame);
    await Future<void>.delayed(delay);
    if (!mounted) return;
    _inCooldown = false;
    setState(() => _hint = 'Align next sheet corner squares');
  }

  Future<void> _captureAndProcess() async {
    final controller = _controller;
    if (_isCapturing || controller == null) return;
    _isCapturing = true;

    try {
      await controller.stopImageStream();
      setState(() => _hint = 'Processing OMR bubbles locally...');

      final xFile = await controller.takePicture();
      final appDir = await getApplicationDocumentsDirectory();
      final scanId = _uuid.v4();
      final warpedPath = p.join(appDir.path, 'warped_$scanId.jpg');
      final nameCropPath = p.join(appDir.path, 'name_$scanId.jpg');

      final output = await compute(
        processSheetIsolate,
        sheetIsolateArgs(
          inputPath: xFile.path,
          warpedOutputPath: warpedPath,
          nameCropOutputPath: nameCropPath,
        ),
      );

      if (!mounted) return;
      if (output == null) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Could not detect all 4 corner marks. Please try again.'),
          ),
        );
        await _resumeAfterCooldown(delay: const Duration(milliseconds: 900));
        return;
      }

      if (widget.purpose == ScanPurpose.masterKey) {
        final keyMap = <int, String>{
          for (final a in output.answers)
            if (a.detectedOption != null) a.questionNumber: a.detectedOption!,
        };
        Navigator.of(context).pop(keyMap);
        return;
      }

      // Run on-device ML Kit OCR on the cropped STUDENT NAME strip (main isolate).
      String detectedName = '';
      if (output.nameCropImagePath != null) {
        setState(() => _hint = 'Reading student name...');
        detectedName =
            await NameOcrService.extractStudentName(output.nameCropImagePath!);
      }

      final initialAnswers = output.answers
          .map((q) => ScanAnswer(
                scanId: scanId,
                questionNumber: q.questionNumber,
                detectedOption: q.detectedOption,
                finalOption: q.detectedOption,
                status: q.status,
                confidence: q.confidence,
                fillRatios: q.fillRatios,
              ))
          .toList();

      if (!mounted) return;

      // ---------- CONTINUOUS BATCH MODE ----------
      if (_batchMode) {
        final rawRoll = output.detectedRollNo.trim();
        final isCleanRoll = rawRoll.isNotEmpty && !rawRoll.contains('?');

        // Prevent accidental double-scanning the exact same sheet.
        if (isCleanRoll && _batchRollNos.contains(rawRoll)) {
          await HapticFeedback.heavyImpact();
          _showBatchBanner(
            'Roll $rawRoll already scanned! Swap to next sheet.',
            isWarning: true,
          );
          await _resumeAfterCooldown(delay: const Duration(milliseconds: 2200));
          return;
        }

        final rollToStore = rawRoll.isNotEmpty
            ? rawRoll
            : 'PENDING-${_batchScans.length + 1}';

        // Roll No -> roster name wins; handwriting OCR is only a fallback.
        final rosterName = await ref
            .read(omrRepositoryProvider)
            .findStudentName(widget.exam.id, rollToStore);
        final finalName = rosterName.isNotEmpty ? rosterName : detectedName;

        final breakdown = ScoreBreakdown.calculate(
          answers: initialAnswers,
          answerKey: _answerKey,
          marksCorrect: widget.exam.marksCorrect,
          marksWrong: widget.exam.marksWrong,
        );
        final now = DateTime.now().millisecondsSinceEpoch;

        final result = ScanResult(
          id: scanId,
          examId: widget.exam.id,
          studentRollNo: rollToStore,
          studentName: finalName.isEmpty ? null : finalName,
          deviceLabel: _deviceLabel,
          totalCorrect: breakdown.correct,
          totalWrong: breakdown.wrong,
          totalBlank: breakdown.blank,
          totalMultiple: breakdown.multiple,
          score: breakdown.score,
          flaggedCount: breakdown.flaggedCount,
          warpedImagePath: output.warpedImagePath,
          nameCropImagePath: output.nameCropImagePath,
          verifiedByTeacher: false,
          scannedAt: now,
          updatedAt: now,
          syncStatus: 'pending',
        );

        // Save locally immediately as a draft so zero sheets are ever lost!
        await ref.read(omrRepositoryProvider).saveScanResult(
              result: result,
              answers: initialAnswers,
              enqueueSync: false,
            );

        await HapticFeedback.mediumImpact();
        if (!mounted) return;

        setState(() {
          _batchScans.add(result);
          if (isCleanRoll) _batchRollNos.add(rawRoll);
        });

        final namePart = finalName.isNotEmpty ? ' • $finalName' : '';
        _showBatchBanner(
          '✓ #${_batchScans.length} • Roll $rollToStore$namePart • Score: ${breakdown.score.toStringAsFixed(1)}',
        );

        await _resumeAfterCooldown(delay: const Duration(milliseconds: 2000));
        return;
      }

      // ---------- SINGLE VERIFY MODE ----------
      final saved = await Navigator.of(context).push<bool>(
        MaterialPageRoute(
          builder: (_) => VerificationScreen(
            exam: widget.exam,
            initialAnswers: initialAnswers,
            warpedImagePath: output.warpedImagePath,
            newScanId: scanId,
            detectedRollNo: output.detectedRollNo,
            rollNeedsReview: output.rollNeedsReview,
            detectedStudentName: detectedName,
            nameCropImagePath: output.nameCropImagePath,
          ),
        ),
      );

      if (!mounted) return;
      if (saved == true) {
        Navigator.of(context).pop(true);
      } else {
        await _resumeAfterCooldown(delay: const Duration(milliseconds: 800));
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Scan failed: $e')),
      );
      await _resumeAfterCooldown(delay: const Duration(milliseconds: 1000));
    }
  }

  Future<void> _openBatchReview() async {
    if (_batchScans.isEmpty) {
      Navigator.of(context).pop(false);
      return;
    }
    final controller = _controller;
    if (controller != null && controller.value.isStreamingImages) {
      await controller.stopImageStream();
    }
    if (!mounted) return;
    final savedAll = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => BatchReviewScreen(
          exam: widget.exam,
          initialResults: List<ScanResult>.from(_batchScans),
        ),
      ),
    );
    if (!mounted) return;
    if (savedAll == true) {
      Navigator.of(context).pop(true);
    } else {
      await _resumeAfterCooldown(delay: const Duration(milliseconds: 700));
    }
  }

  Future<void> _toggleTorch() async {
    final controller = _controller;
    if (controller == null) return;
    _torchOn = !_torchOn;
    await controller.setFlashMode(_torchOn ? FlashMode.torch : FlashMode.off);
    setState(() {});
  }

  @override
  void dispose() {
    _bannerTimer?.cancel();
    _controller?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final controller = _controller;
    if (controller == null || !controller.value.isInitialized) {
      return const Scaffold(
        backgroundColor: Colors.black,
        body: Center(child: CircularProgressIndicator()),
      );
    }

    return PopScope(
      canPop: _batchScans.isEmpty,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && _batchScans.isNotEmpty) {
          _openBatchReview();
        }
      },
      child: Scaffold(
        backgroundColor: Colors.black,
        body: Stack(
          fit: StackFit.expand,
          children: [
            CameraPreview(controller),
            CustomPaint(
              painter: OmrOverlayPainter(
                detectedCorners: _detectedCorners,
                stableProgress:
                    (_stableFrames / _requiredStableFrames).clamp(0.0, 1.0),
                sensorOrientation: _sensorOrientation,
              ),
            ),
            SafeArea(
              child: Align(
                alignment: Alignment.topCenter,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  child: Row(
                    children: [
                      IconButton(
                        icon: const Icon(Icons.arrow_back, color: Colors.white),
                        onPressed: () {
                          if (_batchScans.isNotEmpty) {
                            _openBatchReview();
                          } else {
                            Navigator.of(context).pop();
                          }
                        },
                      ),
                      const Spacer(),
                      if (widget.purpose == ScanPurpose.studentSheet)
                        ChoiceChip(
                          label: Text(
                            _batchMode
                                ? 'Batch ON (${_batchScans.length})'
                                : 'Single Verify',
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          selected: _batchMode,
                          selectedColor: AppTheme.successGreen,
                          labelStyle: TextStyle(
                            color: _batchMode ? Colors.white : Colors.black87,
                          ),
                          onSelected: (v) => setState(() => _batchMode = v),
                        )
                      else
                        const Text(
                          'Scan Answer Key',
                          style: TextStyle(
                            color: Colors.white,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      const Spacer(),
                      IconButton(
                        icon: Icon(
                          _torchOn ? Icons.flash_on : Icons.flash_off,
                          color: _torchOn ? Colors.amber : Colors.white,
                        ),
                        onPressed: _toggleTorch,
                      ),
                    ],
                  ),
                ),
              ),
            ),

            // Toast banner for last scanned sheet in Batch Mode
            if (_lastBatchBanner != null)
              Positioned(
                top: 96,
                left: 16,
                right: 16,
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 10,
                  ),
                  decoration: BoxDecoration(
                    color: _lastBannerIsWarning
                        ? AppTheme.warningAmber.withValues(alpha: 0.94)
                        : AppTheme.successGreen.withValues(alpha: 0.94),
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Text(
                    _lastBatchBanner!,
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      color: Colors.white,
                      fontWeight: FontWeight.w700,
                      fontSize: 13,
                    ),
                  ),
                ),
              ),

            Positioned(
              bottom: 28,
              left: 16,
              right: 16,
              child: Column(
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 10,
                    ),
                    decoration: BoxDecoration(
                      color: Colors.black.withValues(alpha: 0.72),
                      borderRadius: BorderRadius.circular(24),
                    ),
                    child: Text(
                      _hint,
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  const SizedBox(height: 14),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      FloatingActionButton(
                        heroTag: 'manualCapture',
                        backgroundColor: Colors.white,
                        onPressed: _isCapturing ? null : _captureAndProcess,
                        child: _isCapturing
                            ? const CircularProgressIndicator(strokeWidth: 2.5)
                            : const Icon(Icons.camera_alt, color: Colors.black),
                      ),
                      if (_batchMode && _batchScans.isNotEmpty) ...[
                        const SizedBox(width: 16),
                        FloatingActionButton.extended(
                          heroTag: 'doneBatch',
                          backgroundColor: AppTheme.successGreen,
                          foregroundColor: Colors.white,
                          onPressed: _isCapturing ? null : _openBatchReview,
                          icon: const Icon(Icons.done_all_rounded),
                          label: Text(
                            'Done (${_batchScans.length})',
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                        ),
                      ],
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class OmrOverlayPainter extends CustomPainter {
  OmrOverlayPainter({
    required this.detectedCorners,
    required this.stableProgress,
    required this.sensorOrientation,
  });

  final List<Offset>? detectedCorners;
  final double stableProgress;
  final int sensorOrientation;

  Offset _mapToScreen(Offset norm, Size size) {
    switch (sensorOrientation) {
      case 90:
        return Offset((1.0 - norm.dy) * size.width, norm.dx * size.height);
      case 270:
        return Offset(norm.dy * size.width, (1.0 - norm.dx) * size.height);
      default:
        return Offset(norm.dx * size.width, norm.dy * size.height);
    }
  }

  @override
  void paint(Canvas canvas, Size size) {
    const sheetAspect =
        OmrSheetTemplate.innerHeightMm / OmrSheetTemplate.innerWidthMm;
    final guideWidth = size.width * 0.86;
    final guideHeight = (guideWidth * sheetAspect).clamp(0.0, size.height * 0.74);
    final guideRect = Rect.fromCenter(
      center: Offset(size.width / 2, size.height * 0.48),
      width: guideWidth,
      height: guideHeight,
    );

    final dimPath = Path()
      ..addRect(Offset.zero & size)
      ..addRRect(RRect.fromRectAndRadius(guideRect, const Radius.circular(10)))
      ..fillType = PathFillType.evenOdd;
    canvas.drawPath(
      dimPath,
      Paint()..color = Colors.black.withValues(alpha: 0.55),
    );

    final borderColor = stableProgress >= 0.75
        ? Colors.greenAccent
        : (detectedCorners != null ? Colors.amberAccent : Colors.white70);

    canvas.drawRRect(
      RRect.fromRectAndRadius(guideRect, const Radius.circular(10)),
      Paint()
        ..color = borderColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.5,
    );

    final bracketPaint = Paint()
      ..color = borderColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = 5;
    const len = 28.0;
    for (final c in [
      (guideRect.topLeft, 1.0, 1.0),
      (guideRect.topRight, -1.0, 1.0),
      (guideRect.bottomRight, -1.0, -1.0),
      (guideRect.bottomLeft, 1.0, -1.0),
    ]) {
      final p = c.$1;
      canvas.drawLine(p, Offset(p.dx + len * c.$2, p.dy), bracketPaint);
      canvas.drawLine(p, Offset(p.dx, p.dy + len * c.$3), bracketPaint);
    }

    if (detectedCorners != null && detectedCorners!.length == 4) {
      final pts = detectedCorners!.map((p) => _mapToScreen(p, size)).toList();
      final poly = Path()
        ..moveTo(pts[0].dx, pts[0].dy)
        ..lineTo(pts[1].dx, pts[1].dy)
        ..lineTo(pts[2].dx, pts[2].dy)
        ..lineTo(pts[3].dx, pts[3].dy)
        ..close();

      canvas.drawPath(
        poly,
        Paint()
          ..color = Colors.greenAccent.withValues(alpha: 0.16)
          ..style = PaintingStyle.fill,
      );
      canvas.drawPath(
        poly,
        Paint()
          ..color = Colors.greenAccent
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2.5,
      );
    }
  }

  @override
  bool shouldRepaint(covariant OmrOverlayPainter old) =>
      old.detectedCorners != detectedCorners ||
      old.stableProgress != stableProgress;
}
