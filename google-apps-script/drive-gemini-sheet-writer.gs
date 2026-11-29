/**
 * Google Apps Script Web App - Drive Link & Gemini Chat Column Writer
 * Attach this script to your Google Sheet:
 * https://docs.google.com/spreadsheets/d/1nbh8uh7fcLQiPOtPk0_lYOy0NwwWbeaXVRpR2JEskCY/edit
 *
 * Setup:
 *   1. Open the Google Sheet -> Extensions -> Apps Script.
 *   2. Paste this code and save.
 *   3. Project Settings -> Script Properties -> Add:
 *        GOOGLE_SHEET_WRITE_SECRET = <same secret as Render/local env GOOGLE_SHEET_WRITE_SECRET>
 *   4. Deploy -> New deployment -> Type: Web app
 *        - Execute as: Me
 *        - Who has access: Anyone
 *   5. Copy the Web app URL (https://script.google.com/macros/s/.../exec)
 *      into GOOGLE_SHEET_SUBMIT_WEBHOOK_URL in .env.local / Render.
 */

function doPost(e) {
  try {
    var props = PropertiesService.getScriptProperties();
    var expectedSecret = props.getProperty("GOOGLE_SHEET_WRITE_SECRET");
    if (!expectedSecret) {
      return jsonOut_({ ok: false, error: "GOOGLE_SHEET_WRITE_SECRET is not set in Script Properties." });
    }

    var body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (!body.secret || body.secret !== expectedSecret) {
      return jsonOut_({ ok: false, error: "Unauthorized" });
    }

    var targetEmail = String(body.email || "").trim().toLowerCase();
    var targetName = normalizeText_(body.fullName || "");
    var driveLink = String(body.driveLink || "").trim();
    var geminiChatLink = String(body.geminiChatLink || "").trim();

    if (!targetEmail && !targetName) {
      return jsonOut_({ ok: false, error: "Email or Full Name is required." });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheets()[0];
    var data = sheet.getDataRange().getValues();
    if (data.length < 1) {
      return jsonOut_({ ok: false, error: "Spreadsheet is empty." });
    }

    var headers = data[0].map(function (h) {
      return normalizeText_(h);
    });

    var nameCol = findColIndex_(headers, ["name", "full name", "ambassador name"]);
    var emailCol = findColIndex_(headers, ["mail id", "email id", "email", "email address"]);
    var driveCol = findColIndex_(headers, ["drive link", "drive url", "image drive link"]);
    var geminiCol = findColIndex_(headers, ["gemini chat", "gemini chat link", "chat link"]);

    if (driveCol === -1 || geminiCol === -1) {
      return jsonOut_({
        ok: false,
        error: 'Could not find "Drive Link" and "Gemini Chat" columns in sheet headers.'
      });
    }

    var matchedRowIndex = -1;

    // 1. Prefer exact normalized email match
    if (emailCol !== -1 && targetEmail) {
      for (var r = 1; r < data.length; r++) {
        var rowEmail = String(data[r][emailCol] || "").trim().toLowerCase();
        if (rowEmail === targetEmail) {
          matchedRowIndex = r + 1; // 1-based sheet row
          break;
        }
      }
    }

    // 2. Fallback to normalized Name match
    if (matchedRowIndex === -1 && nameCol !== -1 && targetName) {
      for (var r2 = 1; r2 < data.length; r2++) {
        var rowName = normalizeText_(data[r2][nameCol]);
        if (rowName === targetName) {
          matchedRowIndex = r2 + 1;
          break;
        }
      }
    }

    if (matchedRowIndex === -1) {
      return jsonOut_({
        ok: false,
        error: "Ambassador row not found in sheet for " + (targetEmail || targetName)
      });
    }

    sheet.getRange(matchedRowIndex, driveCol + 1).setValue(driveLink);
    sheet.getRange(matchedRowIndex, geminiCol + 1).setValue(geminiChatLink);

    return jsonOut_({
      ok: true,
      updatedRow: matchedRowIndex,
      email: targetEmail,
      fullName: body.fullName || ""
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function normalizeText_(val) {
  return String(val || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function findColIndex_(headers, aliases) {
  for (var i = 0; i < headers.length; i++) {
    if (aliases.indexOf(headers[i]) !== -1) {
      return i;
    }
  }
  return -1;
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
