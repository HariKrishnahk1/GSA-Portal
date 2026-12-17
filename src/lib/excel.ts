import ExcelJS from "exceljs";
import { Readable } from "node:stream";
import { getExcelCacheTtlMs } from "@/lib/env";
import { fetchAllRows, getSupabaseAdmin } from "@/lib/supabase";
import { isValidEmail, normalizeEmail } from "@/lib/auth";
import { logAuditEvent } from "@/lib/audit";
import type { ExcelSyncStats } from "@/types";

export interface ParsedAmbassadorRow {
  email: string;
  fullName: string;
  mobileNumber: string;
  collegeName: string;
  department: string;
}

export interface ParsedExcelResult {
  ambassadors: ParsedAmbassadorRow[];
  totalRowsRead: number;
  duplicateEmails: string[];
  invalidRows: Array<{ row: number; reason: string; email?: string }>;
  sourceType: string;
}

export class ExcelSyncError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExcelSyncError";
  }
}

const EXCEL_URL_SETTING_KEY = "ambassador_excel_url";
const EXCEL_SYNC_STATS_KEY = "last_excel_sync_stats";

let memoryLastSyncAtMs = 0;

export function resetExcelMemoryCache(): void {
  memoryLastSyncAtMs = 0;
}

/**
 * Returns the configured Excel URL (DB override takes precedence over env var).
 */
export async function getConfiguredExcelUrl(): Promise<string> {
  try {
    const supabase = getSupabaseAdmin();
    const { data } = await supabase
      .from("app_settings")
      .select("value")
      .eq("key", EXCEL_URL_SETTING_KEY)
      .maybeSingle();

    const dbUrl = (data?.value as { url?: string } | null)?.url;
    if (dbUrl && dbUrl.trim()) {
      return dbUrl.trim();
    }
  } catch {
    // Fall back to env var if app_settings query fails
  }
  return (process.env.AMBASSADOR_EXCEL_URL || "").trim();
}

export async function setConfiguredExcelUrl(url: string, actorId: string): Promise<void> {
  const cleanUrl = url.trim();
  const parsed = new URL(cleanUrl);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ExcelSyncError("Excel URL must use http:// or https://");
  }

  const supabase = getSupabaseAdmin();
  const { error } = await supabase.from("app_settings").upsert(
    {
      key: EXCEL_URL_SETTING_KEY,
      value: { url: cleanUrl, updatedBy: actorId, updatedAt: new Date().toISOString() },
    },
    { onConflict: "key" }
  );

  if (error) {
    throw new ExcelSyncError(`Failed to save Excel URL: ${error.message}`);
  }

  resetExcelMemoryCache();
  await logAuditEvent(actorId, "excel_url_updated", { host: parsed.host });
}

export async function getLastExcelSyncStats(): Promise<ExcelSyncStats> {
  try {
    const supabase = getSupabaseAdmin();
    const { data } = await supabase
      .from("app_settings")
      .select("value")
      .eq("key", EXCEL_SYNC_STATS_KEY)
      .maybeSingle();

    if (data?.value) {
      return data.value as ExcelSyncStats;
    }
  } catch {
    // ignore
  }
  return {
    lastSyncedAt: null,
    status: "never",
    errorMessage: null,
    totalRowsRead: 0,
    importedCount: 0,
    duplicateCount: 0,
    invalidCount: 0,
    duplicateEmails: [],
    invalidRows: [],
  };
}

function isOneDriveOrSharePointUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return (
      host.includes("sharepoint.com") ||
      host.includes("onedrive.live.com") ||
      host === "1drv.ms"
    );
  } catch {
    return false;
  }
}

function tryConvertGoogleSheetsUrl(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    if (!u.hostname.toLowerCase().includes("docs.google.com")) {
      return null;
    }
    const match = u.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    if (!match) {
      return null;
    }
    const sheetId = match[1];
    const gid = u.searchParams.get("gid");
    return gid
      ? `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=xlsx&gid=${encodeURIComponent(gid)}`
      : `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=xlsx`;
  } catch {
    return null;
  }
}

function encodeSharingUrlForMsGraph(sharingUrl: string): string {
  const b64 = Buffer.from(sharingUrl, "utf8").toString("base64");
  const unpadded = b64.replace(/=+$/g, "").replace(/\//g, "_").replace(/\+/g, "-");
  return `u!${unpadded}`;
}

async function acquireAzureGraphToken(): Promise<string | null> {
  const staticToken = process.env.EXCEL_ACCESS_TOKEN?.trim();
  const tenantId = process.env.AZURE_TENANT_ID?.trim();
  const clientId = process.env.AZURE_CLIENT_ID?.trim();
  const clientSecret = process.env.AZURE_CLIENT_SECRET?.trim();

  if (tenantId && clientId && clientSecret) {
    const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    });

    const resp = await fetch(tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      cache: "no-store",
    });

    if (!resp.ok) {
      const text = await resp.text().catch(() => "");
      throw new ExcelSyncError(
        `Microsoft Azure AD authentication failed (${resp.status}): ${text.slice(0, 200)}`
      );
    }

    const json = (await resp.json()) as { access_token?: string };
    if (!json.access_token) {
      throw new ExcelSyncError("Azure AD token response did not include access_token.");
    }
    return json.access_token;
  }

  return staticToken || null;
}

function buildPublicSharePointDownloadUrl(rawUrl: string): string {
  const u = new URL(rawUrl);
  // OneDrive / SharePoint anonymous share links often download directly with download=1
  if (!u.searchParams.has("download")) {
    u.searchParams.set("download", "1");
  }
  return u.toString();
}

export async function fetchExcelBuffer(rawUrl: string): Promise<{
  buffer: Buffer;
  contentType: string;
  sourceType: string;
}> {
  if (!rawUrl) {
    throw new ExcelSyncError(
      "AMBASSADOR_EXCEL_URL is not configured. Please configure a live Excel URL."
    );
  }

  // 1. Google Sheets link -> export as .xlsx
  const googleExportUrl = tryConvertGoogleSheetsUrl(rawUrl);
  if (googleExportUrl) {
    const resp = await fetch(googleExportUrl, { redirect: "follow", cache: "no-store" });
    if (!resp.ok) {
      throw new ExcelSyncError(
        `Failed to fetch Google Sheet (HTTP ${resp.status}). Ensure the sheet is shared or accessible.`
      );
    }
    const contentType = resp.headers.get("content-type") || "";
    const buf = Buffer.from(await resp.arrayBuffer());
    if (contentType.includes("text/html")) {
      throw new ExcelSyncError(
        "Google Sheet returned a login page instead of an Excel file. Share the sheet with 'Anyone with the link can view' or publish it."
      );
    }
    return { buffer: buf, contentType, sourceType: "google_sheets" };
  }

  // 2. Microsoft OneDrive / SharePoint link
  if (isOneDriveOrSharePointUrl(rawUrl)) {
    const graphToken = await acquireAzureGraphToken();
    if (graphToken) {
      const shareId = encodeSharingUrlForMsGraph(rawUrl);
      const graphUrl = `https://graph.microsoft.com/v1.0/shares/${shareId}/driveItem/content`;
      const resp = await fetch(graphUrl, {
        headers: { Authorization: `Bearer ${graphToken}` },
        redirect: "follow",
        cache: "no-store",
      });
      if (!resp.ok) {
        const errText = await resp.text().catch(() => "");
        throw new ExcelSyncError(
          `Microsoft Graph Excel download failed (HTTP ${resp.status}): ${errText.slice(0, 200)}`
        );
      }
      const contentType = resp.headers.get("content-type") || "";
      const buf = Buffer.from(await resp.arrayBuffer());
      return { buffer: buf, contentType, sourceType: "microsoft_graph" };
    }

    // Fallback for public anonymous OneDrive/SharePoint sharing links
    const downloadUrl = buildPublicSharePointDownloadUrl(rawUrl);
    const resp = await fetch(downloadUrl, { redirect: "follow", cache: "no-store" });
    const contentType = resp.headers.get("content-type") || "";
    const buf = Buffer.from(await resp.arrayBuffer());
    if (!resp.ok || contentType.includes("text/html")) {
      throw new ExcelSyncError(
        "OneDrive/SharePoint returned an HTML sign-in or viewer page instead of the Excel binary. Provide a direct download URL or configure EXCEL_ACCESS_TOKEN / Azure Graph credentials."
      );
    }
    return { buffer: buf, contentType, sourceType: "onedrive_public" };
  }

  // 3. Direct HTTP/HTTPS spreadsheet URL (.xlsx / .csv)
  const headers: Record<string, string> = {};
  if (process.env.EXCEL_ACCESS_TOKEN?.trim()) {
    headers.Authorization = `Bearer ${process.env.EXCEL_ACCESS_TOKEN.trim()}`;
  }

  const resp = await fetch(rawUrl, { headers, redirect: "follow", cache: "no-store" });
  if (!resp.ok) {
    throw new ExcelSyncError(`Failed to fetch Excel URL (HTTP ${resp.status}).`);
  }
  const contentType = resp.headers.get("content-type") || "";
  const buf = Buffer.from(await resp.arrayBuffer());

  if (contentType.includes("text/html")) {
    throw new ExcelSyncError(
      "The configured Excel URL returned an HTML webpage instead of a spreadsheet file."
    );
  }

  return { buffer: buf, contentType, sourceType: "direct_url" };
}

function cellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value).trim();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === "object") {
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text || "").join("").trim();
    }
    if ("text" in value && value.text !== undefined && value.text !== null) {
      const inner = cellToString(value.text as ExcelJS.CellValue);
      if (inner) {
        return inner.replace(/^mailto:/i, "").trim();
      }
    }
    if ("result" in value && value.result !== undefined && value.result !== null) {
      return cellToString(value.result as ExcelJS.CellValue);
    }
    if ("hyperlink" in value && typeof value.hyperlink === "string") {
      return value.hyperlink.replace(/^mailto:/i, "").trim();
    }
    if ("error" in value) {
      return "";
    }
  }
  return String(value).trim();
}

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function mapColumnIndexes(headers: string[]) {
  const findCol = (aliases: string[]): number => {
    for (let i = 0; i < headers.length; i++) {
      const h = normalizeHeader(headers[i]);
      if (aliases.includes(h)) {
        return i;
      }
    }
    for (let i = 0; i < headers.length; i++) {
      const h = normalizeHeader(headers[i]);
      if (aliases.some((a) => h.includes(a))) {
        return i;
      }
    }
    return -1;
  };

  return {
    email: findCol(["email id", "email", "email address", "ambassador email", "mail id", "e mail"]),
    fullName: findCol(["full name", "name", "ambassador name", "student name"]),
    mobileNumber: findCol(["mobile number", "mobile", "phone number", "phone", "contact", "contact number"]),
    collegeName: findCol(["college name", "college", "institution", "institute", "university"]),
    department: findCol(["department", "dept", "branch", "stream"]),
  };
}

function isZipXlsxBuffer(buf: Buffer): boolean {
  return buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x4b; // "PK"
}

/**
 * Parses an Excel (.xlsx) or CSV buffer into normalized ambassador records.
 */
export async function parseExcelBuffer(
  buffer: Buffer,
  contentType = "",
  sourceType = "direct_url"
): Promise<ParsedExcelResult> {
  const workbook = new ExcelJS.Workbook();

  const isCsv =
    !isZipXlsxBuffer(buffer) &&
    (contentType.includes("text/csv") ||
      contentType.includes("text/plain") ||
      buffer.subarray(0, 200).toString("utf8").includes(","));

  try {
    if (isZipXlsxBuffer(buffer)) {
      await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    } else if (isCsv) {
      await workbook.csv.read(Readable.from(buffer));
    } else {
      throw new ExcelSyncError(
        "Unsupported spreadsheet format. Please provide an .xlsx or .csv file."
      );
    }
  } catch (err) {
    if (err instanceof ExcelSyncError) {
      throw err;
    }
    throw new ExcelSyncError(
      `Failed to parse spreadsheet: ${err instanceof Error ? err.message : "Invalid file"}`
    );
  }

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw new ExcelSyncError("The Excel workbook contains no worksheets.");
  }

  const rows: string[][] = [];
  worksheet.eachRow({ includeEmpty: false }, (row) => {
    const values = (row.values as ExcelJS.CellValue[]).slice(1).map(cellToString);
    if (values.some((v) => v.length > 0)) {
      rows.push(values);
    }
  });

  if (rows.length === 0) {
    throw new ExcelSyncError("The Excel sheet is empty.");
  }

  // Locate header row (prefer row with Email column, fallback to row 0)
  let headerRowIndex = 0;
  let colMap = mapColumnIndexes(rows[0]);
  if (colMap.email === -1) {
    for (let i = 1; i < Math.min(rows.length, 5); i++) {
      const candidate = mapColumnIndexes(rows[i]);
      if (candidate.email !== -1) {
        headerRowIndex = i;
        colMap = candidate;
        break;
      }
    }
  }

  if (colMap.email === -1) {
    throw new ExcelSyncError(
      'Could not find an "Email ID" column in the Excel sheet. Expected columns: Email ID, Full Name, Mobile Number, College Name, Department.'
    );
  }

  const seenEmails = new Set<string>();
  const duplicateEmails: string[] = [];
  const invalidRows: Array<{ row: number; reason: string; email?: string }> = [];
  const ambassadors: ParsedAmbassadorRow[] = [];

  for (let i = headerRowIndex + 1; i < rows.length; i++) {
    const rowValues = rows[i];
    const rowNumber = i + 1;
    const rawEmail = rowValues[colMap.email] || "";
    const email = normalizeEmail(rawEmail);

    if (!email) {
      // Check if whole row is blank
      if (rowValues.every((cell) => !cell)) {
        continue;
      }
      invalidRows.push({ row: rowNumber, reason: "Missing email address" });
      continue;
    }

    if (!isValidEmail(email)) {
      invalidRows.push({ row: rowNumber, reason: "Invalid email format", email });
      continue;
    }

    if (seenEmails.has(email)) {
      duplicateEmails.push(email);
      continue;
    }
    seenEmails.add(email);

    const fullName =
      (colMap.fullName >= 0 ? rowValues[colMap.fullName] : "") || email.split("@")[0];
    const mobileNumber = colMap.mobileNumber >= 0 ? rowValues[colMap.mobileNumber] || "" : "";
    const collegeName = colMap.collegeName >= 0 ? rowValues[colMap.collegeName] || "" : "";
    const department = colMap.department >= 0 ? rowValues[colMap.department] || "" : "";

    ambassadors.push({
      email,
      fullName,
      mobileNumber,
      collegeName,
      department,
    });
  }

  return {
    ambassadors,
    totalRowsRead: Math.max(0, rows.length - headerRowIndex - 1),
    duplicateEmails,
    invalidRows,
    sourceType,
  };
}

/**
 * Synchronizes ambassadors from the live Excel URL into Supabase.
 * Uses a configurable TTL cache unless `force: true`.
 */
export async function syncAmbassadorsFromExcel(options?: {
  force?: boolean;
  actorId?: string;
}): Promise<ExcelSyncStats> {
  const force = Boolean(options?.force);
  const actorId = options?.actorId || "system";
  const ttlMs = getExcelCacheTtlMs();
  const nowMs = Date.now();

  if (!force && ttlMs > 0 && memoryLastSyncAtMs > 0 && nowMs - memoryLastSyncAtMs < ttlMs) {
    const stats = await getLastExcelSyncStats();
    if (stats.status === "success" && stats.importedCount > 0) {
      return stats;
    }
  }

  const supabase = getSupabaseAdmin();

  if (!force && ttlMs > 0) {
    const dbStats = await getLastExcelSyncStats();
    if (
      dbStats.status === "success" &&
      dbStats.lastSyncedAt &&
      nowMs - new Date(dbStats.lastSyncedAt).getTime() < ttlMs
    ) {
      memoryLastSyncAtMs = new Date(dbStats.lastSyncedAt).getTime();
      return dbStats;
    }
  }

  const excelUrl = await getConfiguredExcelUrl();
  const nowIso = new Date().toISOString();

  try {
    const { buffer, contentType, sourceType } = await fetchExcelBuffer(excelUrl);
    const parsed = await parseExcelBuffer(buffer, contentType, sourceType);

    if (parsed.ambassadors.length === 0) {
      throw new ExcelSyncError("No valid ambassador email records were found in the Excel sheet.");
    }

    // Upsert active ambassadors in chunks
    const upsertRows = parsed.ambassadors.map((a) => ({
      email: a.email,
      full_name: a.fullName,
      mobile_number: a.mobileNumber,
      college_name: a.collegeName,
      department: a.department,
      is_active: true,
      last_synced_at: nowIso,
    }));

    const chunkSize = 250;
    for (let i = 0; i < upsertRows.length; i += chunkSize) {
      const chunk = upsertRows.slice(i, i + chunkSize);
      const { error } = await supabase
        .from("ambassadors")
        .upsert(chunk, { onConflict: "email" });
      if (error) {
        throw new ExcelSyncError(`Database upsert failed: ${error.message}`);
      }
    }

    // Deactivate ambassadors removed from the live Excel sheet so Excel remains the source of truth
    const activeSet = new Set(parsed.ambassadors.map((a) => a.email));
    const existingRows = await fetchAllRows<{ id: string; email: string; is_active: boolean }>(
      (from, to) =>
        supabase
          .from("ambassadors")
          .select("id, email, is_active")
          .eq("is_active", true)
          .order("id", { ascending: true })
          .range(from, to)
    );

    const removedIds = existingRows
      .filter((r) => !activeSet.has(normalizeEmail(r.email)))
      .map((r) => r.id);

    for (let i = 0; i < removedIds.length; i += 200) {
      await supabase
        .from("ambassadors")
        .update({ is_active: false })
        .in("id", removedIds.slice(i, i + 200));
    }

    const stats: ExcelSyncStats = {
      lastSyncedAt: nowIso,
      status: "success",
      errorMessage: null,
      totalRowsRead: parsed.totalRowsRead,
      importedCount: parsed.ambassadors.length,
      duplicateCount: parsed.duplicateEmails.length,
      invalidCount: parsed.invalidRows.length,
      duplicateEmails: parsed.duplicateEmails.slice(0, 50),
      invalidRows: parsed.invalidRows.slice(0, 50),
      sourceType: parsed.sourceType,
    };

    await supabase
      .from("app_settings")
      .upsert({ key: EXCEL_SYNC_STATS_KEY, value: stats }, { onConflict: "key" });

    memoryLastSyncAtMs = Date.now();
    await logAuditEvent(actorId, "excel_sync_success", {
      importedCount: stats.importedCount,
      duplicateCount: stats.duplicateCount,
      invalidCount: stats.invalidCount,
      deactivatedCount: removedIds.length,
    });

    return stats;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown Excel sync failure";
    const failedStats: ExcelSyncStats = {
      lastSyncedAt: nowIso,
      status: "failed",
      errorMessage: message,
      totalRowsRead: 0,
      importedCount: 0,
      duplicateCount: 0,
      invalidCount: 0,
      duplicateEmails: [],
      invalidRows: [],
    };

    try {
      await supabase
        .from("app_settings")
        .upsert({ key: EXCEL_SYNC_STATS_KEY, value: failedStats }, { onConflict: "key" });
      await logAuditEvent(actorId, "excel_sync_failed", { error: message });
    } catch {
      // ignore secondary logging failure
    }

    throw new ExcelSyncError(message);
  }
}
