/**
 * Google Apps Script Web App backend for OMR Reader.
 *
 * Paste this entire script into:
 *   Google Sheet -> Extensions -> Apps Script -> Code.gs
 * Then Deploy -> New deployment -> Web app:
 *   - Execute as: Me
 *   - Who has access: Anyone
 * Copy the resulting `/exec` URL and paste it in the OMR Reader app Settings.
 *
 * Features:
 *   - Upserts student results idempotently by Scan ID (no duplicates on retry).
 *   - Automatically sorts the `Results` sheet by Score (Highest -> Lowest).
 *   - Computes Dense Ranking (1, 1, 2, 3...) and Awards:
 *       Rank 1 -> First Award
 *       Rank 2 -> Second Award
 *       Rank 3 -> Third Award
 *   - Handles `delete` operations from the app.
 */

const RESULTS_SHEET_NAME = 'Results';
const HEADERS = [
  'Rank',
  'Award',
  'Roll No',
  'Student Name',
  'Correct',
  'Wrong',
  'Blank',
  'Multiple/Unclear',
  'Score',
  'Verified',
  'Scanned At',
  'Scan ID',
  'Exam ID',
  'Device',
];

/**
 * GET ?action=pull returns every stored result so the phones can merge each
 * other's sheets. Without this pull, a phone only ever sees what it scanned
 * itself and the printed class list stays incomplete.
 */
function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || '';
  if (action === 'pull') {
    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      const sheet = getOrCreateResultsSheet_();
      const lastRow = sheet.getLastRow();
      const rows = [];
      if (lastRow > 1) {
        const values = sheet
          .getRange(2, 1, lastRow - 1, HEADERS.length)
          .getValues();
        for (let i = 0; i < values.length; i++) {
          const v = values[i];
          const scanId = String(v[11] || '');
          if (!scanId) continue;
          rows.push({
            id: scanId,
            exam_id: String(v[12] || ''),
            student_roll_no: String(v[2] || ''),
            student_name: String(v[3] || ''),
            total_correct: Number(v[4] || 0),
            total_wrong: Number(v[5] || 0),
            total_blank: Number(v[6] || 0),
            total_multiple: Number(v[7] || 0),
            score: Number(v[8] || 0),
            verified_by_teacher: String(v[9] || '').toUpperCase() === 'YES' ? 1 : 0,
            scanned_at: v[10] ? new Date(v[10]).getTime() : 0,
            updated_at: v[10] ? new Date(v[10]).getTime() : 0,
            device_label: String(v[13] || ''),
          });
        }
      }
      return jsonResponse({ ok: true, count: rows.length, rows: rows });
    } finally {
      lock.releaseLock();
    }
  }
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, service: 'OMR Reader Google Sheet Sync' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const body = JSON.parse(e.postData.contents);
    const entityType = body.entity_type;
    const operation = body.operation;
    const payload = body.payload || {};

    if (entityType !== 'scan_result') {
      // Acknowledge exams / answer_key events cleanly so outbox clears.
      return jsonResponse({ ok: true, ignored: entityType });
    }

    const sheet = getOrCreateResultsSheet_();

    if (operation === 'delete') {
      const targetId = String(body.entity_id || payload.id || '');
      deleteByScanId_(sheet, targetId);
      rerankAndSort_(sheet);
      return jsonResponse({ ok: true, deleted: targetId });
    }

    const r = payload.result || {};
    const scanId = String(r.id || body.entity_id || '');
    const scannedDate = r.scanned_at
      ? Utilities.formatDate(new Date(Number(r.scanned_at)), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm')
      : '';

    const rowData = [
      '', // Rank (computed below)
      '', // Award (computed below)
      String(r.student_roll_no || ''),
      String(r.student_name || ''),
      Number(r.total_correct || 0),
      Number(r.total_wrong || 0),
      Number(r.total_blank || 0),
      Number(r.total_multiple || 0),
      Number(r.score || 0),
      Number(r.verified_by_teacher) === 1 ? 'Yes' : 'No',
      scannedDate,
      scanId,
      String(r.exam_id || ''),
      String(r.device_label || body.device_label || ''),
    ];

    upsertRow_(sheet, scanId, rowData);
    rerankAndSort_(sheet);

    return jsonResponse({ ok: true, scan_id: scanId });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function getOrCreateResultsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(RESULTS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(RESULTS_SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.getRange(1, 1, 1, HEADERS.length)
      .setFontWeight('bold')
      .setBackground('#1565C0')
      .setFontColor('#FFFFFF');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function upsertRow_(sheet, scanId, rowData) {
  const lastRow = sheet.getLastRow();
  const scanIdCol = 12; // Column L = Scan ID
  if (lastRow > 1 && scanId) {
    const ids = sheet.getRange(2, scanIdCol, lastRow - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) === scanId) {
        sheet.getRange(i + 2, 1, 1, rowData.length).setValues([rowData]);
        return;
      }
    }
  }
  sheet.appendRow(rowData);
}

function deleteByScanId_(sheet, scanId) {
  const lastRow = sheet.getLastRow();
  const scanIdCol = 12;
  if (lastRow <= 1 || !scanId) return;
  const ids = sheet.getRange(2, scanIdCol, lastRow - 1, 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === scanId) {
      sheet.deleteRow(i + 2);
    }
  }
}

/**
 * Sorts all student rows by Score DESC (tie-break by Roll No ASC) and assigns
 * Dense Ranking (1, 1, 2, 3...) plus First / Second / Third Award labels.
 */
function rerankAndSort_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return;

  const range = sheet.getRange(2, 1, lastRow - 1, HEADERS.length);
  const rows = range.getValues();

  rows.sort((a, b) => {
    const scoreDiff = Number(b[8]) - Number(a[8]);
    if (Math.abs(scoreDiff) > 0.0001) return scoreDiff > 0 ? 1 : -1;
    return String(a[2]).localeCompare(String(b[2]), undefined, { numeric: true });
  });

  let rank = 0;
  let prevScore = null;
  for (let i = 0; i < rows.length; i++) {
    const score = Number(rows[i][8]);
    if (prevScore === null || Math.abs(prevScore - score) > 0.0001) {
      rank++;
      prevScore = score;
    }
    rows[i][0] = rank;
    rows[i][1] =
      rank === 1 ? 'First Award' :
      rank === 2 ? 'Second Award' :
      rank === 3 ? 'Third Award' : '';
  }

  range.setValues(rows);
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
