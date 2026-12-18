import { fetchAllRows, getSupabaseAdmin } from "@/lib/supabase";
import { getConfiguredExcelUrl, getLastExcelSyncStats } from "@/lib/excel";
import { getSurveySettings } from "@/lib/surveys";
import { getCertificateConfig } from "@/lib/certificates";
import {
  DEFAULT_SUBMISSIONS_SHEET_ID,
  isGoogleSheetWriteConfigured,
} from "@/lib/google-sheet-writer";
import { getAllSubmissions } from "@/lib/submissions-store";

export async function getAdminOverviewData() {
  const supabase = getSupabaseAdmin();

  const [
    ambassadors,
    completions,
    certificates,
    { data: auditLogs },
    submissionRows,
    surveySettings,
    excelSyncStats,
    excelUrl,
    certificateConfig,
  ] = await Promise.all([
    fetchAllRows((from, to) =>
      supabase
        .from("ambassadors")
        .select("*")
        .eq("is_active", true)
        .order("full_name", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows((from, to) =>
      supabase
        .from("survey_completions")
        .select("*")
        .order("id", { ascending: true })
        .range(from, to)
    ),
    fetchAllRows((from, to) =>
      supabase
        .from("certificates")
        .select("*")
        .order("issued_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    supabase.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(25),
    getAllSubmissions(),
    getSurveySettings(),
    getLastExcelSyncStats(),
    getConfiguredExcelUrl(),
    getCertificateConfig(),
  ]);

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

  const submissionByAmb = new Map<
    string,
    {
      geminiPlan2027Link: string;
      generatedImageDriveLink: string;
      googleDocsPublicLink: string;
      lyriaChatLink: string;
      lyriaMp3DriveLink: string;
      sheetSynced: boolean;
      sheetSyncError: string | null;
      submittedAt: string;
    }
  >();
  for (const s of submissionRows) {
    submissionByAmb.set(s.ambassador_id, {
      geminiPlan2027Link: s.gemini_plan_2027_link,
      generatedImageDriveLink: s.generated_image_drive_link,
      googleDocsPublicLink: s.google_docs_public_link,
      lyriaChatLink: s.lyria_chat_link,
      lyriaMp3DriveLink: s.lyria_mp3_drive_link,
      sheetSynced: Boolean(s.sheet_synced),
      sheetSyncError: s.sheet_sync_error || null,
      submittedAt: s.submitted_at,
    });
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
    const sub = submissionByAmb.get(a.id);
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
      mobileNumber: a.mobile_number || "",
      collegeName: a.college_name || "",
      department: a.department || "",
      lastSyncedAt: a.last_synced_at,
      preSurveyStatus: (preDone ? "completed" : "pending") as "completed" | "pending",
      preSubmittedAt: comp?.preCompletedAt || null,
      preResponseId: comp?.preResponseId || null,
      geminiPlan2027Link: sub?.geminiPlan2027Link || null,
      generatedImageDriveLink: sub?.generatedImageDriveLink || null,
      googleDocsPublicLink: sub?.googleDocsPublicLink || null,
      lyriaChatLink: sub?.lyriaChatLink || null,
      lyriaMp3DriveLink: sub?.lyriaMp3DriveLink || null,
      sheetSynced: sub?.sheetSynced ?? false,
      sheetSyncError: sub?.sheetSyncError || null,
      postSurveyStatus: (postDone ? "completed" : "pending") as "completed" | "pending",
      postSubmittedAt: comp?.postCompletedAt || null,
      postResponseId: comp?.postResponseId || null,
      certificateEligible: preDone && postDone,
      certificateId: cert?.certificateId || null,
      certificateIssuedAt: cert?.issuedAt || null,
    };
  });

  return {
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
    submissionsSheet: {
      sheetId: process.env.GOOGLE_SUBMISSIONS_SHEET_ID?.trim() || DEFAULT_SUBMISSIONS_SHEET_ID,
      writeConfigured: await isGoogleSheetWriteConfigured(),
      totalSubmissions: submissionByAmb.size,
      pendingSheetSync: rows.filter((r) => r.geminiPlan2027Link && !r.sheetSynced).length,
    },
    certificateConfig,
    auditLogs: auditLogs || [],
  };
}
