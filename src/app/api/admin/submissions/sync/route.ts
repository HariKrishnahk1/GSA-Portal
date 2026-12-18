import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-guard";
import { syncSubmissionToGoogleSheet } from "@/lib/google-sheet-writer";
import { getAllSubmissions, upsertSubmissionRecord } from "@/lib/submissions-store";
import { logAuditEvent } from "@/lib/audit";

export async function POST(request: Request) {
  const guard = await requireAdmin(request);
  if (guard.errorResponse) return guard.errorResponse;

  const allRows = await getAllSubmissions();
  const rows = allRows.filter((r) => !r.sheet_synced);

  let syncedCount = 0;
  let failedCount = 0;
  let lastError: string | null = null;

  for (const row of rows) {
    const res = await syncSubmissionToGoogleSheet({
      email: row.email,
      fullName: row.full_name,
      geminiPlan2027Link: row.gemini_plan_2027_link,
      generatedImageDriveLink: row.generated_image_drive_link,
      googleDocsPublicLink: row.google_docs_public_link,
      lyriaChatLink: row.lyria_chat_link,
      lyriaMp3DriveLink: row.lyria_mp3_drive_link,
    });

    if (res.synced) {
      syncedCount += 1;
      await upsertSubmissionRecord({
        ...row,
        sheet_synced: true,
        sheet_synced_at: new Date().toISOString(),
        sheet_sync_error: null,
      });
    } else {
      failedCount += 1;
      lastError = res.error || "Sync failed";
      await upsertSubmissionRecord({
        ...row,
        sheet_sync_error: lastError,
      });
    }
  }

  await logAuditEvent(guard.session.email, "admin_sync_submissions_to_sheet", {
    totalChecked: rows.length,
    syncedCount,
    failedCount,
  });

  const hasFailures = failedCount > 0;
  return NextResponse.json(
    {
      ok: !hasFailures,
      syncedCount,
      failedCount,
      error: lastError,
    },
    { status: hasFailures && syncedCount === 0 ? 400 : 200 }
  );
}
