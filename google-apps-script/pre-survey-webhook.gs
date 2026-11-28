/**
 * Google Apps Script - PRE SURVEY Attendance Webhook
 * Attach this script to the Google Sheet linked to the Pre Survey Google Form.
 *
 * Required Script Properties (Project Settings -> Script Properties):
 *   PORTAL_WEBHOOK_URL    = https://your-render-app.onrender.com/api/webhooks/google-forms
 *   GOOGLE_WEBHOOK_SECRET = <exact value of GOOGLE_WEBHOOK_SECRET from Render env>
 *   EMAIL_COLUMN_HEADER   = Email Address   (optional override if your column has a custom header)
 */

var SURVEY_TYPE = "pre_survey";

function onFormSubmit(e) {
  var props = PropertiesService.getScriptProperties();
  var webhookUrl = props.getProperty("PORTAL_WEBHOOK_URL");
  var webhookSecret = props.getProperty("GOOGLE_WEBHOOK_SECRET");
  var customEmailHeader = props.getProperty("EMAIL_COLUMN_HEADER") || "";

  if (!webhookUrl || !webhookSecret) {
    throw new Error("Missing PORTAL_WEBHOOK_URL or GOOGLE_WEBHOOK_SECRET in Script Properties.");
  }

  var email = extractEmailFromEvent_(e, customEmailHeader);
  if (!email) {
    Logger.log("Skipping submission: No valid email found in row " + (e && e.range ? e.range.getRow() : "unknown"));
    return;
  }

  var sheet = e && e.range ? e.range.getSheet() : SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  var rowNumber = e && e.range ? e.range.getRow() : new Date().getTime();
  var spreadsheetId = SpreadsheetApp.getActiveSpreadsheet().getId();

  // Build deterministic unique responseId from spreadsheetId + sheetId + rowNumber
  var responseId = "gsheet_" + spreadsheetId + "_" + sheet.getSheetId() + "_row_" + rowNumber;
  var submittedAt = extractTimestampFromEvent_(e);

  var payload = {
    email: email.trim().toLowerCase(),
    surveyType: SURVEY_TYPE,
    responseId: responseId,
    submittedAt: submittedAt,
    sheetId: spreadsheetId
  };

  var options = {
    method: "post",
    contentType: "application/json",
    headers: {
      "x-webhook-secret": webhookSecret
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };

  var response = UrlFetchApp.fetch(webhookUrl, options);
  var statusCode = response.getResponseCode();
  var body = response.getContentText();

  Logger.log("Webhook response [" + statusCode + "]: " + body);

  if (statusCode < 200 || statusCode >= 300) {
    throw new Error("Webhook failed with HTTP " + statusCode + ": " + body);
  }
}

function extractEmailFromEvent_(e, customHeader) {
  var namedValues = (e && e.namedValues) ? e.namedValues : {};
  var candidateHeaders = [];

  if (customHeader) {
    candidateHeaders.push(customHeader);
  }
  candidateHeaders.push(
    "Email Address",
    "Email",
    "Email ID",
    "Ambassador Email",
    "Participant Email",
    "Username"
  );

  for (var i = 0; i < candidateHeaders.length; i++) {
    var key = candidateHeaders[i];
    if (namedValues[key] && namedValues[key][0]) {
      var val = String(namedValues[key][0]).trim();
      if (val.indexOf("@") !== -1) {
        return val;
      }
    }
  }

  // Fallback: scan all submitted fields for an email-like value
  if (e && e.values && e.values.length) {
    for (var j = 0; j < e.values.length; j++) {
      var cell = String(e.values[j] || "").trim();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cell)) {
        return cell;
      }
    }
  }

  return "";
}

function extractTimestampFromEvent_(e) {
  var namedValues = (e && e.namedValues) ? e.namedValues : {};
  var rawTs = (namedValues["Timestamp"] && namedValues["Timestamp"][0]) || (e && e.values && e.values[0]);

  if (rawTs) {
    var parsed = new Date(rawTs);
    if (!isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  return new Date().toISOString();
}
