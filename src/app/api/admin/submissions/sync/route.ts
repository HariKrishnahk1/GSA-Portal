import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-guard";
import { getSupabaseAdmin } from "@/lib/supabase";
import { syncSubmissionToGoogleSheet } from "@/lib/google-sheet-writer";
import { logAuditEvent } from "@/lib/audit";

export async function POST(request: Request) {
  const guard = await requireAdmin(request);
  if (guard.errorResponse) return guard.errorResponse;

  const supabase = getSupabaseAdmin();
  const { data: rows, error } = await supabase
    .from("ambassador_submissions")
    .select("*")
    .eq("sheet_synced", false);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  let syncedCount = 0;
  let failedCount = 0;
  let lastError: string | null = null;

  for (const row of rows || []) {
    const res = await syncSubmissionToGoogleSheet({
      email: row.email,
      fullName: row.full_name,
      driveLink: row.drive_link,
      geminiChatLink: row.gemini_chat_link,
    });

    if (res.synced) {
      syncedCount += 1;
      await supabase
        .from("ambassador_submissions")
        .update({
          sheet_synced: true,
          sheet_synced_at: new Date().toISOString(),
          sheet_sync_error: null,
        })
        .eq("id", row.id);
    } else {
      failedCount += 1;
      lastError = res.error || "Sync failed";
      await supabase
        .from("ambassador_submissions")
        .update({
          sheet_sync_error: lastError,
        })
        .eq("id", row.id);
    }
  }

  await logAuditEvent(guard.session.email, "admin_sync_submissions_to_sheet", {
    totalChecked: (rows || []).length,
    syncedCount,
    failedCount,
  });

  return NextResponse.json({
    ok: failedCount === 0,
    syncedCount,
    failedCount,
    error: lastError,
  });
}
