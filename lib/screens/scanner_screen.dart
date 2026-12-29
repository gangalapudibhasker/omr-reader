import 'dart:io';
import 'dart:isolate';
import 'dart:typed_data';
import 'package:camera/camera.dart';
import 'package:flutter/material.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:uuid/uuid.dart';
import '../core/omr_sheet_template.dart';
import '../models/omr_models.dart';
import '../services/name_ocr_service.dart';
import '../services/omr_processor.dart';
import 'verification_screen.dart';

enum ScanPurpose { studentSheet, masterKey }

/// Screen 2: Live Camera Scanner with real-time 4-corner fiducial overlay,
/// flash toggle, stability countdown, and auto-capture.
class ScannerScreen extends StatefulWidget {
  const ScannerScreen({
    super.key,
    required this.exam,
    this.purpose = ScanPurpose.studentSheet,
  });

  final Exam exam;
  final ScanPurpose purpose;

  @override
  State<ScannerScreen> createState() => _ScannerScreenState();
}

class _ScannerScreenState extends State<ScannerScreen> {
  static const int _requiredStableFrames = 4;
  static const _uuid = Uuid();

  CameraController? _controller;
  bool _isProcessingFrame = false;
  bool _isCapturing = false;
  bool _torchOn = false;
  int _stableFrames = 0;
  int _sensorOrientation = 90;
  List<Offset>? _detectedCorners;
  String _hint = 'Align all 4 black corner squares inside the frame';

  @override
  void initState() {
    super.initState();
    _initCamera();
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
    await controller.startImageStream(_onCameraFrame);

    if (!mounted) return;
    setState(() => _controller = controller);
  }

  Future<void> _onCameraFrame(CameraImage image) async {
    if (_isProcessingFrame || _isCapturing || !mounted) return;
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

      final result =
          await Isolate.run(() => OmrProcessor.detectCornersFromFrame(payload));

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

      final output = await Isolate.run(
        () => OmrProcessor.processCapturedImage(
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
        _isCapturing = false;
        _stableFrames = 0;
        await controller.startImageStream(_onCameraFrame);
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
        // Teacher chose Rescan
        _isCapturing = false;
        _stableFrames = 0;
        await controller.startImageStream(_onCameraFrame);
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Scan failed: $e')),
      );
      _isCapturing = false;
      _stableFrames = 0;
      await controller.startImageStream(_onCameraFrame);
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

    return Scaffold(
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
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    IconButton(
                      icon: const Icon(Icons.arrow_back, color: Colors.white),
                      onPressed: () => Navigator.of(context).pop(),
                    ),
                    Text(
                      widget.purpose == ScanPurpose.masterKey
                          ? 'Scan Answer Key'
                          : 'Scan Student Sheet',
                      style: const TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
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
          Positioned(
            bottom: 30,
            left: 20,
            right: 20,
            child: Column(
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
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
                FloatingActionButton(
                  heroTag: 'manualCapture',
                  backgroundColor: Colors.white,
                  onPressed: _isCapturing ? null : _captureAndProcess,
                  child: _isCapturing
                      ? const CircularProgressIndicator(strokeWidth: 2.5)
                      : const Icon(Icons.camera_alt, color: Colors.black),
                ),
              ],
            ),
          ),
        ],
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

    // 4 Corner alignment brackets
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

    // Detected quad overlay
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
