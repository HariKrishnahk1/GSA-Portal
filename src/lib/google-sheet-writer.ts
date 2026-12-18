import crypto from "node:crypto";
import { normalizeEmail } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase";

export const DEFAULT_SUBMISSIONS_SHEET_ID = "1nbh8uh7fcLQiPOtPk0_lYOy0NwwWbeaXVRpR2JEskCY";
const SHEET_WRITER_CONFIG_KEY = "google_sheet_writer_config";

export async function getSheetWriterConfig(): Promise<{
  webhookUrl: string;
  writeSecret: string;
}> {
  const envUrl = (process.env.GOOGLE_SHEET_SUBMIT_WEBHOOK_URL || "").trim();
  const envSecret = (process.env.GOOGLE_SHEET_WRITE_SECRET || "").trim();

  if (isSupabaseConfigured()) {
    try {
      const supabase = getSupabaseAdmin();
      const { data } = await supabase
        .from("app_settings")
        .select("value")
        .eq("key", SHEET_WRITER_CONFIG_KEY)
        .maybeSingle();

      const saved = (data?.value || {}) as { webhookUrl?: string; writeSecret?: string };
      return {
        webhookUrl: (saved.webhookUrl || envUrl).trim(),
        writeSecret: (saved.writeSecret || envSecret).trim(),
      };
    } catch {
      // ignore and fall back to env
    }
  }

  return { webhookUrl: envUrl, writeSecret: envSecret };
}

export async function saveSheetWriterConfig(params: {
  webhookUrl: string;
  writeSecret: string;
}): Promise<void> {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase.from("app_settings").upsert(
    {
      key: SHEET_WRITER_CONFIG_KEY,
      value: {
        webhookUrl: params.webhookUrl.trim(),
        writeSecret: params.writeSecret.trim(),
        updatedAt: new Date().toISOString(),
      },
    },
    { onConflict: "key" }
  );
  if (error) {
    throw new Error(`Failed to save Google Sheet writer config: ${error.message}`);
  }
}

export {
  isValidGeminiChatUrl,
  isValidLyriaChatUrl,
  verifyPublicGoogleDoc,
  verifyPublicGoogleDriveImage,
  verifyPublicGoogleDriveMp3,
} from "@/lib/step2-links";

export async function isGoogleSheetWriteConfigured(): Promise<boolean> {
  const cfg = await getSheetWriterConfig();
  return Boolean(
    (cfg.webhookUrl && cfg.writeSecret) || process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim()
  );
}

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

async function getGoogleServiceAccountAccessToken(creds: ServiceAccountCreds): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const claim = Buffer.from(
    JSON.stringify({
      iss: creds.client_email,
      scope: "https://www.googleapis.com/auth/spreadsheets",
      aud: creds.token_uri || "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })
  ).toString("base64url");

  const signInput = `${header}.${claim}`;
  const signature = crypto
    .createSign("RSA-SHA256")
    .update(signInput)
    .sign(creds.private_key, "base64url");
  const jwt = `${signInput}.${signature}`;

  const resp = await fetch(creds.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }).toString(),
    cache: "no-store",
  });

  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`Google OAuth token exchange failed (${resp.status}): ${text.slice(0, 180)}`);
  }

  const json = (await resp.json()) as { access_token?: string };
  if (!json.access_token) {
    throw new Error("Google OAuth response missing access_token.");
  }
  return json.access_token;
}

function columnIndexToA1(zeroBasedCol: number): string {
  let n = zeroBasedCol + 1;
  let col = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return col;
}

function normalizeHeader(val: string): string {
  return val.trim().toLowerCase().replace(/\s+/g, " ");
}

export interface Step2SheetSyncParams {
  email: string;
  fullName: string;
  geminiPlan2027Link: string;
  generatedImageDriveLink: string;
  googleDocsPublicLink: string;
  lyriaChatLink: string;
  lyriaMp3DriveLink: string;
}

async function writeViaServiceAccount(
  params: Step2SheetSyncParams
): Promise<{ synced: boolean; error?: string; updatedRow?: number }> {
  const rawJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  if (!rawJson) {
    return { synced: false, error: "Service account JSON not configured." };
  }

  const creds = JSON.parse(rawJson) as ServiceAccountCreds;
  const sheetId =
    process.env.GOOGLE_SUBMISSIONS_SHEET_ID?.trim() || DEFAULT_SUBMISSIONS_SHEET_ID;
  const token = await getGoogleServiceAccountAccessToken(creds);

  // Read sheet metadata to get first tab title
  const metaResp = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?fields=sheets.properties.title`,
    { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
  );
  if (!metaResp.ok) {
    const t = await metaResp.text().catch(() => "");
    return { synced: false, error: `Google Sheets read failed (${metaResp.status}): ${t.slice(0, 180)}` };
  }
  const meta = (await metaResp.json()) as { sheets?: Array<{ properties?: { title?: string } }> };
  const sheetTitle = meta.sheets?.[0]?.properties?.title || "Sheet1";

  const valuesResp = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(sheetTitle)}`,
    { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
  );
  if (!valuesResp.ok) {
    const t = await valuesResp.text().catch(() => "");
    return { synced: false, error: `Google Sheets values read failed (${valuesResp.status}): ${t.slice(0, 180)}` };
  }
  const valuesJson = (await valuesResp.json()) as { values?: string[][] };
  const rows = valuesJson.values || [];
  if (rows.length === 0) {
    return { synced: false, error: "Target Google Sheet is empty." };
  }

  const headers = rows[0].map((h) => normalizeHeader(String(h || "")));
  const findCol = (aliases: string[]) => headers.findIndex((h) => aliases.includes(h));

  const nameCol = findCol(["name", "full name", "ambassador name"]);
  const emailCol = findCol(["mail id", "email id", "email", "email address"]);
  const plan2027Col = findCol([
    "gemini 2027 plan",
    "gemini 2027 plan chat",
    "2027 plan chat",
    "gemini chat 2027",
    "gemini chat",
    "gemini chat link",
  ]);
  const imageDriveCol = findCol([
    "generated image drive link",
    "generated image link",
    "image drive link",
    "drive link",
    "drive url",
    "gemini image chat",
  ]);
  const docsCol = findCol([
    "google docs",
    "google docs link",
    "public google docs",
    "ai google docs",
    "docs link",
  ]);
  const lyriaChatCol = findCol(["lyria chat", "lyria chat link", "lyria conversation"]);
  const lyriaMp3Col = findCol([
    "lyria mp3 drive link",
    "lyria mp3 link",
    "lyria drive link",
    "mp3 drive link",
  ]);

  const targetUpdates: Array<{ col: number; val: string }> = [
    { col: plan2027Col, val: params.geminiPlan2027Link },
    { col: imageDriveCol, val: params.generatedImageDriveLink },
    { col: docsCol, val: params.googleDocsPublicLink },
    { col: lyriaChatCol, val: params.lyriaChatLink },
    { col: lyriaMp3Col, val: params.lyriaMp3DriveLink },
  ].filter((item) => item.col !== -1);

  if (targetUpdates.length === 0) {
    return {
      synced: false,
      error:
        'Missing Step 2 link columns in sheet (expected headers such as "Gemini 2027 Plan", "Generated Image Drive Link", "Google Docs Link", "Lyria Chat", "Lyria MP3 Drive Link").',
    };
  }

  const targetEmail = normalizeEmail(params.email);
  const targetName = normalizeHeader(params.fullName);
  let matchedRow = -1;

  if (emailCol !== -1) {
    for (let r = 1; r < rows.length; r++) {
      if (normalizeEmail(String(rows[r][emailCol] || "")) === targetEmail) {
        matchedRow = r + 1;
        break;
      }
    }
  }
  if (matchedRow === -1 && nameCol !== -1 && targetName) {
    for (let r = 1; r < rows.length; r++) {
      if (normalizeHeader(String(rows[r][nameCol] || "")) === targetName) {
        matchedRow = r + 1;
        break;
      }
    }
  }

  if (matchedRow === -1) {
    return { synced: false, error: `Row not found in sheet for ${targetEmail || params.fullName}.` };
  }

  const batchData = targetUpdates.map((u) => ({
    range: `${sheetTitle}!${columnIndexToA1(u.col)}${matchedRow}`,
    values: [[u.val]],
  }));

  const batchResp = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values:batchUpdate`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        valueInputOption: "USER_ENTERED",
        data: batchData,
      }),
      cache: "no-store",
    }
  );

  if (!batchResp.ok) {
    const t = await batchResp.text().catch(() => "");
    return { synced: false, error: `Google Sheets update failed (${batchResp.status}): ${t.slice(0, 180)}` };
  }

  return { synced: true, updatedRow: matchedRow };
}

/**
 * Writes the 5 Step 2 public links to the ambassador's matching row in the Google Sheet.
 * Supports either Apps Script Web App (`GOOGLE_SHEET_SUBMIT_WEBHOOK_URL`) or a Service Account.
 */
export async function syncSubmissionToGoogleSheet(
  params: Step2SheetSyncParams
): Promise<{ synced: boolean; error?: string; updatedRow?: number }> {
  const cfg = await getSheetWriterConfig();
  const appsScriptUrl = cfg.webhookUrl;
  const writeSecret = cfg.writeSecret;

  if (appsScriptUrl && writeSecret) {
    try {
      const resp = await fetch(appsScriptUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secret: writeSecret,
          email: normalizeEmail(params.email),
          fullName: params.fullName,
          geminiPlan2027Link: params.geminiPlan2027Link,
          generatedImageDriveLink: params.generatedImageDriveLink,
          googleDocsPublicLink: params.googleDocsPublicLink,
          lyriaChatLink: params.lyriaChatLink,
          lyriaMp3DriveLink: params.lyriaMp3DriveLink,
        }),
        redirect: "follow",
        cache: "no-store",
      });

      const text = await resp.text();
      let parsed: { ok?: boolean; error?: string; updatedRow?: number } = {};
      try {
        parsed = JSON.parse(text) as { ok?: boolean; error?: string; updatedRow?: number };
      } catch {
        return {
          synced: false,
          error: `Apps Script Web App returned non-JSON response (HTTP ${resp.status}). Verify deployment access is "Anyone".`,
        };
      }

      if (!resp.ok || !parsed.ok) {
        return {
          synced: false,
          error: parsed.error || `Apps Script Web App failed (HTTP ${resp.status}).`,
        };
      }

      return { synced: true, updatedRow: parsed.updatedRow };
    } catch (err) {
      return {
        synced: false,
        error: err instanceof Error ? err.message : "Failed to reach Google Sheet Web App.",
      };
    }
  }

  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim()) {
    try {
      return await writeViaServiceAccount(params);
    } catch (err) {
      return {
        synced: false,
        error: err instanceof Error ? err.message : "Service account Google Sheet write failed.",
      };
    }
  }

  return {
    synced: false,
    error:
      "Google Sheet write integration is not configured yet (set GOOGLE_SHEET_SUBMIT_WEBHOOK_URL + GOOGLE_SHEET_WRITE_SECRET).",
  };
}
