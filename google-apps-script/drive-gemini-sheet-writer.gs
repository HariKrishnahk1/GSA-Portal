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
    var geminiPlan2027Link = String(body.geminiPlan2027Link || "").trim();
    var generatedImageDriveLink = String(body.generatedImageDriveLink || "").trim();
    var googleDocsPublicLink = String(body.googleDocsPublicLink || "").trim();
    var lyriaChatLink = String(body.lyriaChatLink || "").trim();
    var lyriaMp3DriveLink = String(body.lyriaMp3DriveLink || "").trim();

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
    var plan2027Col = findColIndex_(headers, ["gemini 2027 plan", "gemini 2027 plan chat", "2027 plan chat", "gemini chat 2027", "gemini chat", "gemini chat link"]);
    var imageDriveCol = findColIndex_(headers, ["generated image drive link", "generated image link", "image drive link", "drive link", "drive url", "gemini image chat"]);
    var docsCol = findColIndex_(headers, ["google docs", "google docs link", "public google docs", "ai google docs", "docs link"]);
    var lyriaChatCol = findColIndex_(headers, ["lyria chat", "lyria chat link", "lyria conversation"]);
    var lyriaMp3Col = findColIndex_(headers, ["lyria mp3 drive link", "lyria mp3 link", "lyria drive link", "mp3 drive link"]);

    if (plan2027Col === -1 && imageDriveCol === -1 && docsCol === -1 && lyriaChatCol === -1 && lyriaMp3Col === -1) {
      return jsonOut_({
        ok: false,
        error: 'Could not find Step 2 link columns (e.g. "Gemini 2027 Plan", "Generated Image Drive Link", "Google Docs Link", "Lyria Chat", "Lyria MP3 Drive Link") in sheet headers.'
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

    if (plan2027Col !== -1) sheet.getRange(matchedRowIndex, plan2027Col + 1).setValue(geminiPlan2027Link);
    if (imageDriveCol !== -1) sheet.getRange(matchedRowIndex, imageDriveCol + 1).setValue(generatedImageDriveLink);
    if (docsCol !== -1) sheet.getRange(matchedRowIndex, docsCol + 1).setValue(googleDocsPublicLink);
    if (lyriaChatCol !== -1) sheet.getRange(matchedRowIndex, lyriaChatCol + 1).setValue(lyriaChatLink);
    if (lyriaMp3Col !== -1) sheet.getRange(matchedRowIndex, lyriaMp3Col + 1).setValue(lyriaMp3DriveLink);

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
