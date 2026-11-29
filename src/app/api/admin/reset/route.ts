import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-guard";
import { getCertificateBucket } from "@/lib/env";
import { resetExcelMemoryCache } from "@/lib/excel";
import { getSupabaseAdmin } from "@/lib/supabase";

export async function POST(request: Request) {
  const guard = await requireAdmin(request);
  if (guard.errorResponse) return guard.errorResponse;

  const supabase = getSupabaseAdmin();
  const bucket = getCertificateBucket();

  // 1. Collect & remove generated certificate PDFs from Storage (preserve templates/)
  const { data: certs, error: certReadErr } = await supabase
    .from("certificates")
    .select("id, certificate_url");

  if (certReadErr) {
    return NextResponse.json(
      { error: `Failed to read certificates: ${certReadErr.message}` },
      { status: 500 }
    );
  }

  const storagePaths = (certs || []).map((c) => c.certificate_url).filter(Boolean);
  let removedStoragePdfs = 0;
  if (storagePaths.length > 0) {
    const { data: removed } = await supabase.storage.from(bucket).remove(storagePaths);
    removedStoragePdfs = (removed || []).length;
  }

  // 2. Clear certificates table
  const { data: deletedCerts, error: certDelErr } = await supabase
    .from("certificates")
    .delete()
    .not("id", "is", null)
    .select("id");

  if (certDelErr) {
    return NextResponse.json(
      { error: `Failed to clear certificates: ${certDelErr.message}` },
      { status: 500 }
    );
  }

  // 3. Clear Drive & Gemini link submissions (if migration 002 has been applied)
  let deletedSubmissionsCount = 0;
  const { data: deletedSubs, error: subDelErr } = await supabase
    .from("ambassador_submissions")
    .delete()
    .not("id", "is", null)
    .select("id");

  if (!subDelErr) {
    deletedSubmissionsCount = (deletedSubs || []).length;
  }

  // 4. Clear all survey completions so every ambassador starts fresh from Step 1
  const { data: deletedCompletions, error: compDelErr } = await supabase
    .from("survey_completions")
    .delete()
    .not("id", "is", null)
    .select("id");

  if (compDelErr) {
    return NextResponse.json(
      { error: `Failed to clear survey completions: ${compDelErr.message}` },
      { status: 500 }
    );
  }

  // 5. Clear all audit logs (intentionally do not write a new log row afterwards so logs start at 0)
  const { data: deletedLogs, error: logDelErr } = await supabase
    .from("audit_logs")
    .delete()
    .not("id", "is", null)
    .select("id");

  if (logDelErr) {
    return NextResponse.json(
      { error: `Failed to clear audit logs: ${logDelErr.message}` },
      { status: 500 }
    );
  }

  // 6. Reset in-memory Excel cache timestamp
  resetExcelMemoryCache();

  return NextResponse.json({
    ok: true,
    deleted: {
      auditLogs: (deletedLogs || []).length,
      surveyCompletions: (deletedCompletions || []).length,
      submissions: deletedSubmissionsCount,
      certificates: (deletedCerts || []).length,
      storagePdfs: removedStoragePdfs,
    },
  });
}
