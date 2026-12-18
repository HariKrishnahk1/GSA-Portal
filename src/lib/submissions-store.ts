import { fetchAllRows, getSupabaseAdmin } from "@/lib/supabase";

export interface AmbassadorSubmissionRecord {
  ambassador_id: string;
  email: string;
  full_name: string;
  gemini_plan_2027_link: string;
  generated_image_drive_link: string;
  google_docs_public_link: string;
  lyria_chat_link: string;
  lyria_mp3_drive_link: string;
  sheet_synced: boolean;
  sheet_synced_at: string | null;
  sheet_sync_error: string | null;
  submitted_at: string;
}

const APP_SETTINGS_PREFIX = "submission:";

export function isStep2SubmissionComplete(
  record: Partial<AmbassadorSubmissionRecord> | null | undefined
): boolean {
  if (!record) return false;
  return Boolean(
    record.gemini_plan_2027_link?.trim() &&
      record.generated_image_drive_link?.trim() &&
      record.google_docs_public_link?.trim() &&
      record.lyria_chat_link?.trim() &&
      record.lyria_mp3_drive_link?.trim()
  );
}

function isSchemaFallbackError(error: { message?: string; code?: string } | null | undefined): boolean {
  if (!error) return false;
  const msg = (error.message || "").toLowerCase();
  return (
    error.code === "42P01" ||
    error.code === "42703" ||
    error.code === "PGRST204" ||
    error.code === "PGRST205" ||
    msg.includes("ambassador_submissions") ||
    msg.includes("gemini_plan_2027_link") ||
    msg.includes("generated_image_drive_link") ||
    msg.includes("schema cache") ||
    msg.includes("column")
  );
}

export async function getSubmissionForAmbassador(
  ambassadorId: string
): Promise<AmbassadorSubmissionRecord | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("ambassador_submissions")
    .select("*")
    .eq("ambassador_id", ambassadorId)
    .maybeSingle();

  if (!error) {
    const row = data as AmbassadorSubmissionRecord | null;
    if (isStep2SubmissionComplete(row)) {
      return row;
    }
    // Check fallback if migration 003 columns have not been applied yet
    const { data: fallback } = await supabase
      .from("app_settings")
      .select("value")
      .eq("key", `${APP_SETTINGS_PREFIX}${ambassadorId}`)
      .maybeSingle();

    const fbRow = (fallback?.value as AmbassadorSubmissionRecord | null) || null;
    return isStep2SubmissionComplete(fbRow) ? fbRow : null;
  }

  if (!isSchemaFallbackError(error)) {
    throw new Error(`Failed to fetch submission: ${error.message}`);
  }

  const { data: fallback } = await supabase
    .from("app_settings")
    .select("value")
    .eq("key", `${APP_SETTINGS_PREFIX}${ambassadorId}`)
    .maybeSingle();

  const fbRow = (fallback?.value as AmbassadorSubmissionRecord | null) || null;
  return isStep2SubmissionComplete(fbRow) ? fbRow : null;
}

export async function getAllSubmissions(): Promise<AmbassadorSubmissionRecord[]> {
  const supabase = getSupabaseAdmin();
  let primaryRows: AmbassadorSubmissionRecord[] = [];
  try {
    primaryRows = await fetchAllRows<AmbassadorSubmissionRecord>((from, to) =>
      supabase
        .from("ambassador_submissions")
        .select("*")
        .order("id", { ascending: true })
        .range(from, to)
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (!isSchemaFallbackError({ message: msg })) {
      throw new Error(`Failed to load submissions: ${msg}`);
    }
  }

  const byAmbassador = new Map<string, AmbassadorSubmissionRecord>();
  for (const row of primaryRows) {
    if (isStep2SubmissionComplete(row)) {
      byAmbassador.set(row.ambassador_id, row);
    }
  }

  const fallbackRows = await fetchAllRows<{ key: string; value: AmbassadorSubmissionRecord }>(
    (from, to) =>
      supabase
        .from("app_settings")
        .select("key, value")
        .like("key", `${APP_SETTINGS_PREFIX}%`)
        .order("key", { ascending: true })
        .range(from, to)
  );

  for (const item of fallbackRows) {
    const rec = item.value;
    if (rec && rec.ambassador_id && isStep2SubmissionComplete(rec)) {
      if (!byAmbassador.has(rec.ambassador_id)) {
        byAmbassador.set(rec.ambassador_id, rec);
      }
    }
  }

  return Array.from(byAmbassador.values());
}

export async function upsertSubmissionRecord(
  record: AmbassadorSubmissionRecord
): Promise<AmbassadorSubmissionRecord> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("ambassador_submissions")
    .upsert(record, { onConflict: "ambassador_id" })
    .select("*")
    .single();

  if (!error && data) {
    return data as AmbassadorSubmissionRecord;
  }

  if (!isSchemaFallbackError(error)) {
    throw new Error(`Failed to save submission: ${error?.message || "Unknown error"}`);
  }

  const { error: fbErr } = await supabase.from("app_settings").upsert(
    {
      key: `${APP_SETTINGS_PREFIX}${record.ambassador_id}`,
      value: record,
    },
    { onConflict: "key" }
  );

  if (fbErr) {
    throw new Error(`Failed to save submission: ${fbErr.message}`);
  }
  return record;
}

export async function clearAllSubmissionRecords(): Promise<number> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("ambassador_submissions")
    .delete()
    .not("id", "is", null)
    .select("id");

  const primaryCount = !error ? (data || []).length : 0;

  const { data: fbDeleted } = await supabase
    .from("app_settings")
    .delete()
    .like("key", `${APP_SETTINGS_PREFIX}%`)
    .select("key");

  return primaryCount + (fbDeleted || []).length;
}
