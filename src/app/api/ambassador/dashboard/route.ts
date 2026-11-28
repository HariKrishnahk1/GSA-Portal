import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/auth";
import { getPublicPortalMeta, isSupabaseConfigured } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase";
import { getSurveySettings } from "@/lib/surveys";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getServerSession();
  if (!session || session.role !== "ambassador" || !session.ambassadorId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }

  const supabase = getSupabaseAdmin();
  const [{ data: ambassador, error: ambErr }, surveySettings, { data: completions }, { data: certificate }] =
    await Promise.all([
      supabase
        .from("ambassadors")
        .select("id, email, full_name, mobile_number, college_name, department, is_active")
        .eq("id", session.ambassadorId)
        .eq("is_active", true)
        .maybeSingle(),
      getSurveySettings(),
      supabase
        .from("survey_completions")
        .select("survey_type, status, submitted_at, response_id")
        .eq("ambassador_id", session.ambassadorId),
      supabase
        .from("certificates")
        .select("certificate_id, issued_at")
        .eq("ambassador_id", session.ambassadorId)
        .maybeSingle(),
    ]);

  if (ambErr || !ambassador) {
    return NextResponse.json(
      { error: "Ambassador account is inactive or no longer in the Excel database." },
      { status: 403 }
    );
  }

  const preCompletion = (completions || []).find(
    (c) => c.survey_type === "pre_survey" && c.status === "completed"
  );
  const postCompletion = (completions || []).find(
    (c) => c.survey_type === "post_survey" && c.status === "completed"
  );

  const certificateEligible = Boolean(preCompletion && postCompletion);
  const portalMeta = getPublicPortalMeta();

  return NextResponse.json({
    ambassador: {
      id: ambassador.id,
      email: ambassador.email,
      fullName: ambassador.full_name,
      mobileNumber: ambassador.mobile_number,
      collegeName: ambassador.college_name,
      department: ambassador.department,
      gid: portalMeta.ambassadorGid,
      supportEmail: portalMeta.ambassadorSupportEmail,
    },
    surveys: {
      preSurvey: {
        url: surveySettings.pre_survey.survey_url,
        isUnlocked: true,
        status: preCompletion ? "completed" : "pending",
        submittedAt: preCompletion?.submitted_at || null,
      },
      postSurvey: {
        url: surveySettings.post_survey.survey_url,
        isUnlocked: Boolean(surveySettings.post_survey.is_unlocked),
        status: postCompletion ? "completed" : "pending",
        submittedAt: postCompletion?.submitted_at || null,
      },
    },
    certificate: {
      isUnlocked: certificateEligible,
      certificateId: certificate?.certificate_id || null,
      issuedAt: certificate?.issued_at || null,
    },
  });
}
