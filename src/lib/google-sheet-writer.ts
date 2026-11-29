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

export function isValidGoogleDriveUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    return host === "drive.google.com" || host === "docs.google.com";
  } catch {
    return false;
  }
}

export function isValidGeminiChatUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    return (
      host === "share.gemini.google" ||
      host.endsWith(".gemini.google") ||
      host === "gemini.google.com" ||
      host.endsWith(".gemini.google.com") ||
      host === "g.co" ||
      host === "aistudio.google.com" ||
      host === "bard.google.com"
    );
  } catch {
    return false;
  }
}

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

async function writeViaServiceAccount(params: {
  email: string;
  fullName: string;
  driveLink: string;
  geminiChatLink: string;
}): Promise<{ synced: boolean; error?: string; updatedRow?: number }> {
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
  const driveCol = findCol(["drive link", "drive url", "image drive link"]);
  const geminiCol = findCol(["gemini chat", "gemini chat link", "chat link"]);

  if (driveCol === -1 || geminiCol === -1) {
    return { synced: false, error: 'Missing "Drive Link" or "Gemini Chat" column in sheet.' };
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

  const driveRange = `${sheetTitle}!${columnIndexToA1(driveCol)}${matchedRow}`;
  const geminiRange = `${sheetTitle}!${columnIndexToA1(geminiCol)}${matchedRow}`;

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
        data: [
          { range: driveRange, values: [[params.driveLink]] },
          { range: geminiRange, values: [[params.geminiChatLink]] },
        ],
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
 * Writes Drive Link and Gemini Chat Link to the ambassador's matching row in the Google Sheet.
 * Supports either Apps Script Web App (`GOOGLE_SHEET_SUBMIT_WEBHOOK_URL`) or a Service Account.
 */
export async function syncSubmissionToGoogleSheet(params: {
  email: string;
  fullName: string;
  driveLink: string;
  geminiChatLink: string;
}): Promise<{ synced: boolean; error?: string; updatedRow?: number }> {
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
          driveLink: params.driveLink,
          geminiChatLink: params.geminiChatLink,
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
