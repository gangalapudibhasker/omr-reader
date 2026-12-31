import 'dart:convert';

/// Where the name shown on the verification screen came from.
enum NameSource { roster, ocr }

enum BubbleStatus { marked, blank, multipleOrUnclear }

extension BubbleStatusX on BubbleStatus {
  String get dbValue => name;

  static BubbleStatus fromDb(String value) => BubbleStatus.values.firstWhere(
        (e) => e.name == value,
        orElse: () => BubbleStatus.blank,
      );
}

class Exam {
  final String id;
  final String title;
  final String subject;
  final String grade;
  final int totalQuestions;
  final double marksCorrect;
  final double marksWrong;
  final int createdAt;
  final int updatedAt;
  final String syncStatus;

  const Exam({
    required this.id,
    required this.title,
    this.subject = 'Mathematics',
    this.grade = '10',
    this.totalQuestions = 100,
    this.marksCorrect = 1.0,
    this.marksWrong = 0.0,
    required this.createdAt,
    required this.updatedAt,
    this.syncStatus = 'pending',
  });

  Map<String, Object?> toDb() => {
        'id': id,
        'title': title,
        'subject': subject,
        'grade': grade,
        'total_questions': totalQuestions,
        'marks_correct': marksCorrect,
        'marks_wrong': marksWrong,
        'created_at': createdAt,
        'updated_at': updatedAt,
        'sync_status': syncStatus,
      };

  factory Exam.fromDb(Map<String, Object?> m) => Exam(
        id: m['id']! as String,
        title: m['title']! as String,
        subject: m['subject']! as String,
        grade: m['grade']! as String,
        totalQuestions: m['total_questions']! as int,
        marksCorrect: (m['marks_correct']! as num).toDouble(),
        marksWrong: (m['marks_wrong']! as num).toDouble(),
        createdAt: m['created_at']! as int,
        updatedAt: m['updated_at']! as int,
        syncStatus: m['sync_status']! as String,
      );

  Exam copyWith({
    String? title,
    String? subject,
    String? grade,
    double? marksCorrect,
    double? marksWrong,
    int? updatedAt,
    String? syncStatus,
  }) =>
      Exam(
        id: id,
        title: title ?? this.title,
        subject: subject ?? this.subject,
        grade: grade ?? this.grade,
        totalQuestions: totalQuestions,
        marksCorrect: marksCorrect ?? this.marksCorrect,
        marksWrong: marksWrong ?? this.marksWrong,
        createdAt: createdAt,
        updatedAt: updatedAt ?? this.updatedAt,
        syncStatus: syncStatus ?? this.syncStatus,
      );
}

class QuestionRead {
  final int questionNumber; // 1..100
  final String? detectedOption; // 'A'|'B'|'C'|'D'|null
  final BubbleStatus status;
  final double confidence; // 0..1
  final Map<String, double> fillRatios;

  const QuestionRead({
    required this.questionNumber,
    required this.detectedOption,
    required this.status,
    required this.confidence,
    required this.fillRatios,
  });

  bool get isFlagged =>
      status == BubbleStatus.multipleOrUnclear ||
      (status == BubbleStatus.marked && confidence < 0.68);
}

class ScanAnswer {
  final String scanId;
  final int questionNumber;
  final String? detectedOption;
  final String? finalOption;
  final BubbleStatus status;
  final double confidence;
  final Map<String, double> fillRatios;
  final bool isOverridden;

  const ScanAnswer({
    required this.scanId,
    required this.questionNumber,
    required this.detectedOption,
    required this.finalOption,
    required this.status,
    required this.confidence,
    required this.fillRatios,
    this.isOverridden = false,
  });

  bool get needsAttention =>
      !isOverridden &&
      (status == BubbleStatus.multipleOrUnclear ||
          (status == BubbleStatus.marked && confidence < 0.68));

  ScanAnswer copyWith({
    String? finalOption,
    bool clearFinalOption = false,
    bool? isOverridden,
  }) =>
      ScanAnswer(
        scanId: scanId,
        questionNumber: questionNumber,
        detectedOption: detectedOption,
        finalOption: clearFinalOption ? null : (finalOption ?? this.finalOption),
        status: status,
        confidence: confidence,
        fillRatios: fillRatios,
        isOverridden: isOverridden ?? this.isOverridden,
      );

  Map<String, Object?> toDb() => {
        'scan_id': scanId,
        'question_number': questionNumber,
        'detected_option': detectedOption,
        'final_option': finalOption,
        'status': status.dbValue,
        'confidence': confidence,
        'fill_ratios_json': jsonEncode(fillRatios),
        'is_overridden': isOverridden ? 1 : 0,
      };

  factory ScanAnswer.fromDb(Map<String, Object?> m) {
    final rawRatios = jsonDecode(m['fill_ratios_json']! as String) as Map<String, dynamic>;
    return ScanAnswer(
      scanId: m['scan_id']! as String,
      questionNumber: m['question_number']! as int,
      detectedOption: m['detected_option'] as String?,
      finalOption: m['final_option'] as String?,
      status: BubbleStatusX.fromDb(m['status']! as String),
      confidence: (m['confidence']! as num).toDouble(),
      fillRatios: rawRatios.map((k, v) => MapEntry(k, (v as num).toDouble())),
      isOverridden: (m['is_overridden']! as int) == 1,
    );
  }
}

class ScanResult {
  final String id;
  final String examId;
  final String studentRollNo;
  final String? studentName;
  final int totalCorrect;
  final int totalWrong;
  final int totalBlank;
  final int totalMultiple;
  final double score;
  final int flaggedCount;
  final String? warpedImagePath;
  final String? nameCropImagePath;
  final bool verifiedByTeacher;
  final int scannedAt;
  final int updatedAt;
  final String syncStatus;
  final String? lastSyncError;

  /// Friendly label of the phone that produced this scan ("Redmi Note 12"…).
  /// Filled locally at capture time and for records pulled down from the
  /// Google Sheet, so a merged class list shows who scanned what.
  final String? deviceLabel;

  const ScanResult({
    required this.id,
    required this.examId,
    required this.studentRollNo,
    this.studentName,
    required this.totalCorrect,
    required this.totalWrong,
    required this.totalBlank,
    required this.totalMultiple,
    required this.score,
    required this.flaggedCount,
    this.warpedImagePath,
    this.nameCropImagePath,
    this.verifiedByTeacher = false,
    required this.scannedAt,
    required this.updatedAt,
    this.syncStatus = 'pending',
    this.lastSyncError,
    this.deviceLabel,
  });

  Map<String, Object?> toDb() => {
        'id': id,
        'exam_id': examId,
        'student_roll_no': studentRollNo,
        'student_name': studentName,
        'total_correct': totalCorrect,
        'total_wrong': totalWrong,
        'total_blank': totalBlank,
        'total_multiple': totalMultiple,
        'score': score,
        'flagged_count': flaggedCount,
        'warped_image_path': warpedImagePath,
        'name_crop_image_path': nameCropImagePath,
        'verified_by_teacher': verifiedByTeacher ? 1 : 0,
        'scanned_at': scannedAt,
        'updated_at': updatedAt,
        'sync_status': syncStatus,
        'last_sync_error': lastSyncError,
        'device_label': deviceLabel,
      };

  factory ScanResult.fromDb(Map<String, Object?> m) => ScanResult(
        id: m['id']! as String,
        examId: m['exam_id']! as String,
        studentRollNo: m['student_roll_no']! as String,
        studentName: m['student_name'] as String?,
        totalCorrect: m['total_correct']! as int,
        totalWrong: m['total_wrong']! as int,
        totalBlank: m['total_blank']! as int,
        totalMultiple: m['total_multiple']! as int,
        score: (m['score']! as num).toDouble(),
        flaggedCount: m['flagged_count']! as int,
        warpedImagePath: m['warped_image_path'] as String?,
        nameCropImagePath: m['name_crop_image_path'] as String?,
        verifiedByTeacher: (m['verified_by_teacher']! as int) == 1,
        scannedAt: m['scanned_at']! as int,
        updatedAt: m['updated_at']! as int,
        syncStatus: m['sync_status']! as String,
        lastSyncError: m['last_sync_error'] as String?,
        deviceLabel: m['device_label'] as String?,
      );

  /// Builds a read-only copy of a row that was pulled DOWN from the Google
  /// Sheet (i.e. scanned on another phone). Image paths are never present for
  /// such rows, and answers are not synced, so this record cannot be re-graded
  /// here — it exists so the merged class list, ranking and prints are complete.
  factory ScanResult.fromSync(Map<String, Object?> m, {required String fallbackExamId}) =>
      ScanResult(
        id: m['id']! as String,
        examId: (m['exam_id'] as String?) ?? fallbackExamId,
        studentRollNo: (m['student_roll_no'] as String?) ?? '',
        studentName: m['student_name'] as String?,
        totalCorrect: (m['total_correct'] as num?)?.toInt() ?? 0,
        totalWrong: (m['total_wrong'] as num?)?.toInt() ?? 0,
        totalBlank: (m['total_blank'] as num?)?.toInt() ?? 0,
        totalMultiple: (m['total_multiple'] as num?)?.toInt() ?? 0,
        score: (m['score'] as num?)?.toDouble() ?? 0,
        flaggedCount: (m['flagged_count'] as num?)?.toInt() ?? 0,
        verifiedByTeacher: ((m['verified_by_teacher'] as num?)?.toInt() ?? 0) == 1,
        scannedAt: (m['scanned_at'] as num?)?.toInt() ?? 0,
        updatedAt: (m['updated_at'] as num?)?.toInt() ?? 0,
        // 'synced' keeps it out of the outbox so a pulled row is never pushed back.
        syncStatus: 'synced',
        deviceLabel: m['device_label'] as String?,
      );
}

class DashboardStats {
  final int totalScanned;
  final double averageScore;
  final double highestScore;
  final int pendingSyncCount;
  final int needsReviewCount;
  final int answerKeyCount;

  const DashboardStats({
    required this.totalScanned,
    required this.averageScore,
    required this.highestScore,
    required this.pendingSyncCount,
    required this.needsReviewCount,
    required this.answerKeyCount,
  });
}

class ScoreBreakdown {
  final int correct;
  final int wrong;
  final int blank;
  final int multiple;
  final double score;
  final int flaggedCount;

  const ScoreBreakdown({
    required this.correct,
    required this.wrong,
    required this.blank,
    required this.multiple,
    required this.score,
    required this.flaggedCount,
  });

  static ScoreBreakdown calculate({
    required List<ScanAnswer> answers,
    required Map<int, String> answerKey,
    required double marksCorrect,
    required double marksWrong,
  }) {
    int correct = 0;
    int wrong = 0;
    int blank = 0;
    int multiple = 0;
    int flagged = 0;

    for (final a in answers) {
      if (a.needsAttention) flagged++;
      final chosen = a.finalOption;
      if (chosen == null) {
        if (a.status == BubbleStatus.multipleOrUnclear && !a.isOverridden) {
          multiple++;
        } else {
          blank++;
        }
        continue;
      }
      final keyOpt = answerKey[a.questionNumber];
      if (keyOpt == null) continue;
      if (chosen == keyOpt) {
        correct++;
      } else {
        wrong++;
      }
    }

    final score = (correct * marksCorrect) + (wrong * marksWrong);
    return ScoreBreakdown(
      correct: correct,
      wrong: wrong,
      blank: blank,
      multiple: multiple,
      score: score,
      flaggedCount: flagged,
    );
  }
}

/// Student result paired with Dense Rank (`1, 1, 2, 3...`) and Award label.
class RankedResult {
  final ScanResult result;
  final int rank;
  final String award; // 'First Award' | 'Second Award' | 'Third Award' | ''

  const RankedResult({
    required this.result,
    required this.rank,
    required this.award,
  });
}

/// Computes Dense Ranking (`1, 1, 2, 3...`) sorted Highest Score -> Lowest Score,
/// tie-broken by Roll Number ascending for clean printed/exported lists.
class DenseRanker {
  const DenseRanker._();

  static String awardForRank(int rank) => switch (rank) {
        1 => 'First Award',
        2 => 'Second Award',
        3 => 'Third Award',
        _ => '',
      };

  static List<RankedResult> rankResults(List<ScanResult> results) {
    if (results.isEmpty) return const [];

    final sorted = List<ScanResult>.from(results)
      ..sort((a, b) {
        final diff = b.score - a.score;
        if (diff.abs() > 0.0001) return diff > 0 ? 1 : -1;
        return a.studentRollNo.compareTo(b.studentRollNo);
      });

    final ranked = <RankedResult>[];
    int currentRank = 0;
    double? prevScore;

    for (final r in sorted) {
      if (prevScore == null || (prevScore - r.score).abs() > 0.0001) {
        currentRank++;
        prevScore = r.score;
      }
      ranked.add(
        RankedResult(
          result: r,
          rank: currentRank,
          award: awardForRank(currentRank),
        ),
      );
    }

    return ranked;
  }
}

class SheetSyncSettings {
  final String googleSheetUrl;
  final bool autoSyncOnSave;

  const SheetSyncSettings({
    this.googleSheetUrl = '',
    this.autoSyncOnSave = true,
  });

  bool get isConfigured => googleSheetUrl.trim().startsWith('https://');
}
