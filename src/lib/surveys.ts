import { getSupabaseAdmin } from "@/lib/supabase";
import { normalizeEmail, isValidEmail } from "@/lib/auth";
import { logAuditEvent } from "@/lib/audit";
import { getPublicPortalMeta } from "@/lib/env";
import {
  getSubmissionForAmbassador,
  isStep2SubmissionComplete,
} from "@/lib/submissions-store";
import type { SurveySettingRecord, SurveyType } from "@/types";

export const DEFAULT_PRE_SURVEY_URL = "https://producttrialsurvey.geministudentambassador.com/";
export const DEFAULT_POST_SURVEY_URL = "https://producttrialfeedback.geministudentambassador.com/";

export async function getSurveySettings(): Promise<Record<SurveyType, SurveySettingRecord>> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from("survey_settings").select("*");

  if (error) {
    throw new Error(`Failed to load survey settings: ${error.message}`);
  }

  const rows = (data || []) as SurveySettingRecord[];
  let pre = rows.find((r) => r.survey_type === "pre_survey");
  let post = rows.find((r) => r.survey_type === "post_survey");

  // Ensure default rows exist if DB was freshly migrated without seed
  if (!pre) {
    const { data: insertedPre } = await supabase
      .from("survey_settings")
      .upsert(
        {
          survey_type: "pre_survey",
          survey_url: DEFAULT_PRE_SURVEY_URL,
          is_unlocked: true,
        },
        { onConflict: "survey_type" }
      )
      .select("*")
      .single();
    pre = insertedPre as SurveySettingRecord;
  }

  if (!post) {
    const { data: insertedPost } = await supabase
      .from("survey_settings")
      .upsert(
        {
          survey_type: "post_survey",
          survey_url: DEFAULT_POST_SURVEY_URL,
          is_unlocked: true,
        },
        { onConflict: "survey_type" }
      )
      .select("*")
      .single();
    post = insertedPost as SurveySettingRecord;
  }

  return {
    pre_survey: pre,
    post_survey: post,
  };
}

export async function getAmbassadorDashboardPayload(ambassadorId: string) {
  const supabase = getSupabaseAdmin();
  const [
    { data: ambassador, error: ambErr },
    surveySettings,
    { data: completions },
    { data: certificate },
    submissionRow,
  ] = await Promise.all([
    supabase
      .from("ambassadors")
      .select("id, email, full_name, mobile_number, college_name, department, is_active")
      .eq("id", ambassadorId)
      .eq("is_active", true)
      .maybeSingle(),
    getSurveySettings(),
    supabase
      .from("survey_completions")
      .select("survey_type, status, submitted_at, response_id")
      .eq("ambassador_id", ambassadorId),
    supabase
      .from("certificates")
      .select("certificate_id, issued_at")
      .eq("ambassador_id", ambassadorId)
      .maybeSingle(),
    getSubmissionForAmbassador(ambassadorId),
  ]);

  if (ambErr || !ambassador) {
    return null;
  }

  const preCompletion = (completions || []).find(
    (c) => c.survey_type === "pre_survey" && c.status === "completed"
  );
  const postCompletion = (completions || []).find(
    (c) => c.survey_type === "post_survey" && c.status === "completed"
  );

  const preDone = Boolean(preCompletion);
  const submissionDone = isStep2SubmissionComplete(submissionRow);
  const postDone = Boolean(postCompletion);
  const portalMeta = getPublicPortalMeta();

  return {
    ambassador: {
      id: ambassador.id,
      email: ambassador.email,
      fullName: ambassador.full_name,
      mobileNumber: ambassador.mobile_number || "",
      collegeName: ambassador.college_name || "",
      department: ambassador.department || "",
      gid: portalMeta.ambassadorGid,
      supportEmail: portalMeta.ambassadorSupportEmail,
    },
    surveys: {
      preSurvey: {
        url: surveySettings.pre_survey.survey_url,
        isUnlocked: true,
        status: (preDone ? "completed" : "pending") as "completed" | "pending",
        submittedAt: preCompletion?.submitted_at || null,
      },
      submission: {
        isUnlocked: true,
        status: (submissionDone ? "completed" : "pending") as "completed" | "pending",
        geminiPlan2027Link: submissionRow?.gemini_plan_2027_link || "",
        generatedImageDriveLink: submissionRow?.generated_image_drive_link || "",
        googleDocsPublicLink: submissionRow?.google_docs_public_link || "",
        lyriaChatLink: submissionRow?.lyria_chat_link || "",
        lyriaMp3DriveLink: submissionRow?.lyria_mp3_drive_link || "",
        sheetSynced: Boolean(submissionRow?.sheet_synced),
        sheetSyncError: submissionRow?.sheet_sync_error || null,
        submittedAt: submissionRow?.submitted_at || null,
      },
      postSurvey: {
        url: surveySettings.post_survey.survey_url,
        // Post Survey unlocks after BOTH Pre Survey and Drive/Gemini link submission are completed (or if already completed)
        isUnlocked:
          preDone && (submissionDone || postDone) && Boolean(surveySettings.post_survey.is_unlocked),
        status: (postDone ? "completed" : "pending") as "completed" | "pending",
        submittedAt: postCompletion?.submitted_at || null,
      },
    },
    certificate: {
      isUnlocked: preDone && postDone,
      certificateId: certificate?.certificate_id || null,
      issuedAt: certificate?.issued_at || null,
    },
  };
}

export async function recordVerifiedSurveySubmission(params: {
  email: string;
  surveyType: SurveyType;
  responseId: string;
  submittedAt: string;
}): Promise<{
  recorded: boolean;
  duplicate: boolean;
  reason?: string;
  ambassadorId?: string;
}> {
  const email = normalizeEmail(params.email);
  if (!isValidEmail(email)) {
    return { recorded: false, duplicate: false, reason: "Invalid email address" };
  }

  const supabase = getSupabaseAdmin();

  // Verify email belongs to an active registered ambassador
  const { data: ambassador, error: ambErr } = await supabase
    .from("ambassadors")
    .select("id, email, is_active")
    .eq("email", email)
    .maybeSingle();

  if (ambErr) {
    throw new Error(`Ambassador lookup failed: ${ambErr.message}`);
  }

  if (!ambassador || !ambassador.is_active) {
    await logAuditEvent("webhook:google-forms", "survey_webhook_unregistered_email", {
      email,
      surveyType: params.surveyType,
      responseId: params.responseId,
    });
    return {
      recorded: false,
      duplicate: false,
      reason: "Email is not registered as an active ambassador",
    };
  }

  // Prevent duplicate submissions for same ambassador + survey type OR same responseId
  const { data: existing } = await supabase
    .from("survey_completions")
    .select("id, response_id")
    .eq("ambassador_id", ambassador.id)
    .eq("survey_type", params.surveyType)
    .maybeSingle();

  if (existing) {
    return {
      recorded: false,
      duplicate: true,
      ambassadorId: ambassador.id,
      reason: "Survey completion already recorded",
    };
  }

  const parsedDate = new Date(params.submittedAt);
  const validTimestamp = isNaN(parsedDate.getTime())
    ? new Date().toISOString()
    : parsedDate.toISOString();

  const { error: insertErr } = await supabase.from("survey_completions").insert({
    ambassador_id: ambassador.id,
    email,
    survey_type: params.surveyType,
    status: "completed",
    response_id: params.responseId.trim(),
    submitted_at: validTimestamp,
  });

  if (insertErr) {
    // Handle race-condition unique constraint violations idempotently
    if (insertErr.code === "23505") {
      return {
        recorded: false,
        duplicate: true,
        ambassadorId: ambassador.id,
        reason: "Duplicate submission ignored",
      };
    }
    throw new Error(`Failed to record survey completion: ${insertErr.message}`);
  }

  await logAuditEvent("webhook:google-forms", "survey_completion_verified", {
    ambassadorId: ambassador.id,
    email,
    surveyType: params.surveyType,
    responseId: params.responseId,
    submittedAt: validTimestamp,
  });

  return {
    recorded: true,
    duplicate: false,
    ambassadorId: ambassador.id,
  };
}
