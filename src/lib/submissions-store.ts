import { getSupabaseAdmin } from "@/lib/supabase";

export interface AmbassadorSubmissionRecord {
  ambassador_id: string;
  email: string;
  full_name: string;
  drive_link: string;
  gemini_chat_link: string;
  sheet_synced: boolean;
  sheet_synced_at: string | null;
  sheet_sync_error: string | null;
  submitted_at: string;
}

const APP_SETTINGS_PREFIX = "submission:";

function isMissingTableError(error: { message?: string; code?: string } | null | undefined): boolean {
  if (!error) return false;
  const msg = (error.message || "").toLowerCase();
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    msg.includes("ambassador_submissions")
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
    return (data as AmbassadorSubmissionRecord | null) || null;
  }

  if (!isMissingTableError(error)) {
    throw new Error(`Failed to fetch submission: ${error.message}`);
  }

  // Fallback to app_settings when migration 002 has not been applied yet
  const { data: fallback } = await supabase
    .from("app_settings")
    .select("value")
    .eq("key", `${APP_SETTINGS_PREFIX}${ambassadorId}`)
    .maybeSingle();

  return (fallback?.value as AmbassadorSubmissionRecord | null) || null;
}

export async function getAllSubmissions(): Promise<AmbassadorSubmissionRecord[]> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from("ambassador_submissions").select("*");

  if (!error) {
    return (data as AmbassadorSubmissionRecord[]) || [];
  }

  if (!isMissingTableError(error)) {
    throw new Error(`Failed to load submissions: ${error.message}`);
  }

  const { data: fallbackRows } = await supabase
    .from("app_settings")
    .select("key, value")
    .like("key", `${APP_SETTINGS_PREFIX}%`);

  return (fallbackRows || [])
    .map((r) => r.value as AmbassadorSubmissionRecord | null)
    .filter((v): v is AmbassadorSubmissionRecord => Boolean(v && v.ambassador_id));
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

  if (!isMissingTableError(error)) {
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
