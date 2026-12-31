import 'dart:io';

import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';
import 'package:opencv_dart/opencv_dart.dart' as cv;

/// On-device OCR of the handwritten `STUDENT NAME` strip.
///
/// Two things were making this return an empty string on real sheets:
///  1. the strip is only ~59 px tall in the warped image — far too few pixels
///     per stroke for ML Kit, and
///  2. a single recognition pass on a grey, low-contrast crop often returns
///     nothing at all.
///
/// So the crop is upscaled 4x and contrast-normalised, then recognised twice
/// (normal and binarised); the most letter-rich reading wins. This is still
/// best-effort — handwriting OCR is never guaranteed — which is exactly why
/// the app matches the bubbled Roll No against the typed roster list first.
class NameOcrService {
  const NameOcrService._();

  static Future<String> extractStudentName(String nameCropPath) async {
    if (!File(nameCropPath).existsSync()) return '';

    final recognizer = TextRecognizer(script: TextRecognitionScript.latin);
    try {
      // Candidate 1: 4x cubic upscale + contrast (keeps pen strokes soft).
      // Candidate 2: the same, then binarised — better for dim photos and
      //              greyish paper.
      final variants = <String>[];
      for (final binarise in const [false, true]) {
        final path = '${nameCropPath}_v${variants.length}.png';
        if (_prepareStrip(nameCropPath, path, binarise: binarise)) {
          variants.add(path);
        }
      }

      var best = '';
      for (final path in variants) {
        try {
          final recognized = await recognizer
              .processImage(InputImage.fromFilePath(path))
              .timeout(const Duration(seconds: 12));
          final cleaned = _clean(recognized.text);
          if (cleaned.length > best.length) best = cleaned;
        } catch (_) {
          // keep whatever we already have
        } finally {
          try {
            File(path).deleteSync();
          } catch (_) {}
        }
        if (best.length >= 6) break; // good enough, no need to keep trying
      }
      return best;
    } catch (_) {
      return '';
    } finally {
      await recognizer.close();
    }
  }

  /// Upscales and contrast-normalises the strip with OpenCV.
  /// Returns false if the file could not be read.
  static bool _prepareStrip(String srcPath, String outPath,
      {required bool binarise}) {
    cv.Mat? src;
    cv.Mat? big;
    cv.Mat? out;
    try {
      src = cv.imread(srcPath, flags: cv.IMREAD_GRAYSCALE);
      if (src.isEmpty) return false;

      big = cv.resize(
        src,
        (src.cols * 4, src.rows * 4),
        interpolation: cv.INTER_CUBIC,
      );

      if (binarise) {
        // THRESH_OTSU picks the ink level from the histogram itself, so it
        // adapts to pen darkness and paper brightness without tuning.
        final (_, bin) = cv.threshold(
          big,
          0,
          255,
          cv.THRESH_BINARY + cv.THRESH_OTSU,
        );
        out = bin;
      } else {
        out = big;
      }

      if (!cv.imwrite(outPath, out)) return false;
      return true;
    } catch (_) {
      return false;
    } finally {
      src?.dispose();
      big?.dispose();
      out?.dispose();
    }
  }

  static String _clean(String text) {
    final raw = text
        .replaceAll(RegExp(r'STUDENT\s*NAME', caseSensitive: false), ' ')
        .replaceAll(RegExp(r'WRITE\s*IN\s*CAPITAL', caseSensitive: false), ' ')
        .replaceAll(RegExp(r'[^a-zA-Z.\s\-]'), ' ')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();
    if (raw.length < 2) return '';
    // A one-letter reading is noise, not a name.
    if (!raw.contains(' ') && raw.length < 3) return '';
    return _toTitleCase(raw);
  }

  static String _toTitleCase(String input) {
    return input
        .split(' ')
        .where((w) => w.isNotEmpty)
        .map((w) => w.length == 1
            ? w.toUpperCase()
            : '${w[0].toUpperCase()}${w.substring(1).toLowerCase()}')
        .join(' ');
  }
}
