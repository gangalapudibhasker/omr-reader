import 'dart:io';
import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';

/// Offline on-device OCR helper for reading the handwritten/printed name inside
/// the cropped `STUDENT NAME` box on the deskewed OMR sheet.
///
/// Works best with neat printed / BLOCK CAPITAL letters. Always returns a safe
/// cleaned string (never throws) so teachers can quickly verify or edit on Screen 3.
class NameOcrService {
  const NameOcrService._();

  static Future<String> extractStudentName(String nameCropPath) async {
    if (!File(nameCropPath).existsSync()) return '';

    final recognizer = TextRecognizer(script: TextRecognitionScript.latin);
    try {
      final inputImage = InputImage.fromFilePath(nameCropPath);
      final recognized = await recognizer.processImage(inputImage);

      final raw = recognized.text
          .replaceAll(RegExp(r'STUDENT\s*NAME', caseSensitive: false), ' ')
          .replaceAll(RegExp(r'[^a-zA-Z.\s]'), ' ')
          .replaceAll(RegExp(r'\s+'), ' ')
          .trim();

      if (raw.length < 2) return '';
      return _toTitleCase(raw);
    } catch (_) {
      return '';
    } finally {
      await recognizer.close();
    }
  }

  static String _toTitleCase(String input) {
    return input
        .split(' ')
        .where((w) => w.isNotEmpty)
        .map((w) =>
            w.length == 1 ? w.toUpperCase() : '${w[0].toUpperCase()}${w.substring(1).toLowerCase()}')
        .join(' ');
  }
}
