# OMR Reader (Flutter + On-Device OpenCV)

Offline-first cross-platform mobile OMR Scanner app for **Grade 10 Mathematics (100 MCQs, options A–D)**.

## Project Structure

- `lib/core/omr_sheet_template.dart` — **Single source of truth** for the A4 sheet geometry (4 fiducials, orientation bar, 4×25 bubble grid, `1274 × 1883 px` canonical warp at `7 px/mm`).
- `lib/services/omr_processor.dart` — On-device `opencv_dart` pipeline (YUV420/BGRA luminance extraction, 4-corner fiducial detection, perspective warp, automatic 180° orientation fix, inner-bubble fill ratio + dual-criterion classification).
- `lib/data/` — SQLite (`sqflite`) schema, repository, and transactional outbox (`sync_queue`) for the offline-first **Sync to Cloud** button.
- `lib/services/export_service.dart` — Export class results to **CSV** or **PDF** and share via WhatsApp / Email (`share_plus`).
- `lib/services/sheet_pdf_generator.dart` — In-app generator for the matching printable blank A4 sheet.
- `lib/screens/` — 4 core screens:
  1. `dashboard_screen.dart` — Total scanned, avg score, answer key progress, pending sync count, Export CSV/PDF, Sync, Print blank sheet.
  2. `scanner_screen.dart` — Live camera stream with `CustomPainter` guide overlay, real-time 4-corner polygon, flash toggle, stability countdown, and auto-capture.
  3. `verification_screen.dart` — Warped sheet preview, flagged-only filter chip, tap-to-override 100-MCQ list, live score recalculation.
  4. `answer_key_screen.dart` — Exam title, marking scheme (`+1 / 0` or negative marking), fast 100-MCQ key entry, plus **Scan Master Key** shortcut.
- `docs/schema.sql` — Standalone SQLite DDL reference.
- `templates/` — Ready-to-print `omr_sheet_100mcq_a4.pdf`, `omr_sheet_100mcq_a4.svg`, and the zero-dependency generator script `generate_omr_pdf.py`.

## Setup on a Machine with Flutter Installed

1. Generate the native Android/iOS folders (without overwriting `lib/` or `pubspec.yaml`):
   ```bash
   flutter create . --platforms=android,ios --org com.school.omrreader
   flutter pub get
   ```
2. **Android** (`android/app/build.gradle` & `android/app/src/main/AndroidManifest.xml`):
   - Set `minSdk = 24` (recommended for `camera` + `opencv_dart`).
   - Add `<uses-permission android:name="android.permission.CAMERA"/>`.
   - Add `<uses-permission android:name="android.permission.INTERNET"/>` (for optional Cloud Sync).
3. **iOS** (`ios/Runner/Info.plist` & `ios/Podfile`):
   - Add `NSCameraUsageDescription` describing OMR sheet scanning.
   - Set `platform :ios, '12.0'` (or higher) in `Podfile`.
4. **Cloud Sync Endpoint**:
   - Replace `_defaultEndpoint` in `lib/data/sync_service.dart` with your backend REST API (e.g., Supabase Edge Function / Firebase Cloud Function / custom server).
5. Run on a physical device (camera scanning requires real hardware):
   ```bash
   flutter run --release
   ```

## Printing & Calibration Tips

- Print `templates/omr_sheet_100mcq_a4.pdf` on **A4 paper at 100% scale** (*do not* select "Fit to Page").
- Students should fill bubbles completely using a **dark blue/black ballpoint pen or HB pencil**.
- If your school printer/scanner tends to produce lighter marks, tune `_minMarkFill` (`0.28`) and `_minContrastGap` (`0.15`) in `lib/services/omr_processor.dart` using ~10 sample sheets.
