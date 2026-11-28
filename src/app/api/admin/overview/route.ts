import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-guard";
import { getSupabaseAdmin } from "@/lib/supabase";
import { getConfiguredExcelUrl, getLastExcelSyncStats } from "@/lib/excel";
import { getSurveySettings } from "@/lib/surveys";
import { getCertificateConfig } from "@/lib/certificates";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireAdmin();
  if (guard.errorResponse) return guard.errorResponse;

  const supabase = getSupabaseAdmin();

  const [
    { data: ambassadors, error: ambErr },
    { data: completions, error: compErr },
    { data: certificates, error: certErr },
    { data: auditLogs },
    surveySettings,
    excelSyncStats,
    excelUrl,
    certificateConfig,
  ] = await Promise.all([
    supabase
      .from("ambassadors")
      .select("*")
      .eq("is_active", true)
      .order("full_name", { ascending: true }),
    supabase.from("survey_completions").select("*"),
    supabase.from("certificates").select("*").order("issued_at", { ascending: false }),
    supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(25),
    getSurveySettings(),
    getLastExcelSyncStats(),
    getConfiguredExcelUrl(),
    getCertificateConfig(),
  ]);

  if (ambErr || compErr || certErr) {
    return NextResponse.json(
      { error: ambErr?.message || compErr?.message || certErr?.message || "Query failed" },
      { status: 500 }
    );
  }

  const completionByAmb = new Map<
    string,
    {
      preCompletedAt: string | null;
      preResponseId: string | null;
      postCompletedAt: string | null;
      postResponseId: string | null;
    }
  >();

  for (const c of completions || []) {
    const entry = completionByAmb.get(c.ambassador_id) || {
      preCompletedAt: null,
      preResponseId: null,
      postCompletedAt: null,
      postResponseId: null,
    };
    if (c.survey_type === "pre_survey" && c.status === "completed") {
      entry.preCompletedAt = c.submitted_at;
      entry.preResponseId = c.response_id;
    }
    if (c.survey_type === "post_survey" && c.status === "completed") {
      entry.postCompletedAt = c.submitted_at;
      entry.postResponseId = c.response_id;
    }
    completionByAmb.set(c.ambassador_id, entry);
  }

  const certByAmb = new Map<string, { certificateId: string; issuedAt: string }>();
  for (const cert of certificates || []) {
    certByAmb.set(cert.ambassador_id, {
      certificateId: cert.certificate_id,
      issuedAt: cert.issued_at,
    });
  }

  let preCount = 0;
  let postCount = 0;
  let bothCount = 0;
  const collegeSet = new Set<string>();
  const deptSet = new Set<string>();

  const rows = (ambassadors || []).map((a) => {
    const comp = completionByAmb.get(a.id);
    const cert = certByAmb.get(a.id);
    const preDone = Boolean(comp?.preCompletedAt);
    const postDone = Boolean(comp?.postCompletedAt);

    if (preDone) preCount += 1;
    if (postDone) postCount += 1;
    if (preDone && postDone) bothCount += 1;

    if (a.college_name) collegeSet.add(a.college_name);
    if (a.department) deptSet.add(a.department);

    return {
      id: a.id,
      email: a.email,
      fullName: a.full_name,
      mobileNumber: a.mobile_number,
      collegeName: a.college_name,
      department: a.department,
      lastSyncedAt: a.last_synced_at,
      preSurveyStatus: preDone ? "completed" : "pending",
      preSubmittedAt: comp?.preCompletedAt || null,
      preResponseId: comp?.preResponseId || null,
      postSurveyStatus: postDone ? "completed" : "pending",
      postSubmittedAt: comp?.postCompletedAt || null,
      postResponseId: comp?.postResponseId || null,
      certificateEligible: preDone && postDone,
      certificateId: cert?.certificateId || null,
      certificateIssuedAt: cert?.issuedAt || null,
    };
  });

  return NextResponse.json({
    overview: {
      totalEligibleAmbassadors: rows.length,
      totalPreCompletions: preCount,
      totalPostCompletions: postCount,
      totalCompletedAmbassadors: bothCount,
      totalCertificatesGenerated: (certificates || []).length,
      lastExcelSyncAt: excelSyncStats.lastSyncedAt,
    },
    ambassadors: rows,
    filters: {
      colleges: Array.from(collegeSet).sort(),
      departments: Array.from(deptSet).sort(),
    },
    excel: {
      hasUrlConfigured: Boolean(excelUrl),
      configuredUrl: excelUrl,
      stats: excelSyncStats,
    },
    surveySettings: {
      preSurvey: {
        surveyUrl: surveySettings.pre_survey.survey_url,
        isUnlocked: true,
        updatedAt: surveySettings.pre_survey.updated_at,
      },
      postSurvey: {
        surveyUrl: surveySettings.post_survey.survey_url,
        isUnlocked: surveySettings.post_survey.is_unlocked,
        updatedAt: surveySettings.post_survey.updated_at,
      },
    },
    certificateConfig,
    auditLogs: auditLogs || [],
  });
}
