import { NextResponse } from "next/server";
import { google } from "googleapis";
import { db } from "@/db";
import { scans } from "@/db/schema";
import { getActiveKey } from "@/lib/seed";
import { awardFor, gradeFromPercent, rankRows } from "@/lib/scoring";

export const dynamic = "force-dynamic";

/**
 * Google Sheets sync — answers "does the data land in a Google Sheet?" YES:
 * point these env vars at a service account and this route upserts every
 * scanned student into a spreadsheet (tab "Results", keyed by Roll No so
 * re-syncing never duplicates) and rewrites the podium into tab "Awards".
 *
 *   GOOGLE_SHEETS_SPREADSHEET_ID  = the sheet id from the URL
 *   GOOGLE_SERVICE_ACCOUNT_EMAIL  = ...@....iam.gserviceaccount.com
 *   GOOGLE_PRIVATE_KEY            = the PEM private key ("-----BEGIN PRIVATE KEY-----...")
 *
 * Share the spreadsheet with the service-account email (Editor).
 */

const RESULTS_TAB = "Results";
const AWARDS_TAB = "Awards";

const RESULTS_HEADER = [
  "Synced At",
  "Rank",
  "Award",
  "Roll No",
  "Student Name",
  "Class",
  "Correct",
  "Wrong",
  "Blank",
  "Double marks",
  "Score",
  "Score %",
  "Grade",
  "Status",
  "Capture Mode",
  "Device",
];

function readConfig() {
  const id = process.env.GOOGLE_SHEETS_SPREADSHEET_ID?.trim();
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  const key = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
  const configured = !!(id && email && key);
  return { id, email, key, configured };
}

export async function GET() {
  const cfg = readConfig();
  return NextResponse.json({
    configured: cfg.configured,
    spreadsheetId: cfg.id ?? null,
    tabs: [RESULTS_TAB, AWARDS_TAB],
    message: cfg.configured
      ? "Google Sheets is linked — POST to push results."
      : "Not configured yet.",
    hint: cfg.configured
      ? undefined
      : "Create a service account at console.cloud.google.com, enable the Google Sheets API, create a key (JSON), share your spreadsheet with the service-account email, then set GOOGLE_SHEETS_SPREADSHEET_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_PRIVATE_KEY in .env and restart.",
  });
}

export async function POST(request: Request) {
  const cfg = readConfig();
  if (!cfg.configured) {
    const g = await GET();
    return NextResponse.json(
      { ...(await g.json()), ok: false },
      { status: 503 },
    );
  }

  const body = (await request.json().catch(() => ({}))) as { class?: string };
  const key = await getActiveKey();

  let rows = await db.select().from(scans);
  if (body.class && body.class !== "all") rows = rows.filter((r) => r.className === body.class);

  const ranked = rankRows(rows);

  try {
    const auth = new google.auth.JWT({
      email: cfg.email,
      key: cfg.key,
      scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    });
    const sheets = google.sheets({ version: "v4", auth });
    const spreadsheetId = cfg.id!;

    // make sure both tabs exist
    const meta = await sheets.spreadsheets.get({ spreadsheetId });
    const existingTabs = new Set(
      (meta.data.sheets ?? []).map((s) => s.properties?.title ?? ""),
    );
    const toAdd: string[] = [];
    if (!existingTabs.has(RESULTS_TAB)) toAdd.push(RESULTS_TAB);
    if (!existingTabs.has(AWARDS_TAB)) toAdd.push(AWARDS_TAB);
    if (toAdd.length) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
          requests: toAdd.map((title) => ({
            addSheet: { properties: { title } },
          })),
        },
      });
    }

    // header row
    const headerRes = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${RESULTS_TAB}!A1:P1`,
    });
    if (!headerRes.data.values || headerRes.data.values.length === 0) {
      await sheets.spreadsheets.values.append({
        spreadsheetId,
        range: `${RESULTS_TAB}!A1`,
        valueInputOption: "RAW",
        requestBody: { values: [RESULTS_HEADER] },
      });
    }

    // index existing rows by roll number (column D)
    const colRes = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${RESULTS_TAB}!D:D`,
    });
    const rollToRow = new Map<string, number>();
    (colRes.data.values ?? []).forEach((row, i) => {
      const roll = String(row[0] ?? "").trim();
      if (roll && i > 0) rollToRow.set(roll, i + 1); // 1-based, header = row 1
    });

    const now = new Date().toISOString();
    let updated = 0;
    let appended = 0;

    for (const r of ranked) {
      const g = gradeFromPercent(r.scorePercent);
      const values = [
        now,
        `#${r.rank}`,
        awardFor(r.rank),
        r.rollNumber,
        r.studentName || "-",
        r.className,
        r.correctCount,
        r.wrongCount,
        r.unansweredCount,
        r.ambiguousCount,
        String(r.score),
        String(r.scorePercent),
        g.grade,
        r.status,
        r.captureMode,
        r.deviceInfo ?? "",
      ];
      const existingRow = rollToRow.get(r.rollNumber);
      if (existingRow) {
        await sheets.spreadsheets.values.update({
          spreadsheetId,
          range: `${RESULTS_TAB}!A${existingRow}:P${existingRow}`,
          valueInputOption: "RAW",
          requestBody: { values: [values] },
        });
        updated++;
      } else {
        await sheets.spreadsheets.values.append({
          spreadsheetId,
          range: `${RESULTS_TAB}!A:P`,
          valueInputOption: "RAW",
          insertDataOption: "INSERT_ROWS",
          requestBody: { values: [values] },
        });
        rollToRow.set(r.rollNumber, (rollToRow.size ?? 0) + 2);
        appended++;
      }
    }

    // Awards tab: rewrite the podium (top 3, ties included)
    const podium = ranked.filter((r) => r.rank <= 3);
    await sheets.spreadsheets.values.clear({
      spreadsheetId,
      range: `${AWARDS_TAB}!A1:G100`,
    });
    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: `${AWARDS_TAB}!A1`,
      valueInputOption: "RAW",
      requestBody: {
        values: [
          ["Rank", "Award", "Roll No", "Student Name", "Class", "Score %", "Grade"],
          ...podium.map((r) => [
            `#${r.rank}`,
            awardFor(r.rank),
            r.rollNumber,
            r.studentName || "-",
            r.className,
            String(r.scorePercent),
            gradeFromPercent(r.scorePercent).grade,
          ]),
        ],
      },
    });

    return NextResponse.json({
      ok: true,
      configured: true,
      spreadsheetId,
      url: `https://docs.google.com/spreadsheets/d/${spreadsheetId}`,
      rows: ranked.length,
      updated,
      appended,
      awards: podium.length,
      exam: key?.examTitle ?? null,
      syncedAt: now,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      {
        ok: false,
        error: msg,
        hint: "Check that the Sheets API is enabled for the service account and that the spreadsheet is shared with its email (Editor).",
      },
      { status: 500 },
    );
  }
}
