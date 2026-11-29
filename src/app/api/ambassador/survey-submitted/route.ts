import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession, verifyCsrfOrigin } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase";
import { getSurveySettings, recordVerifiedSurveySubmission } from "@/lib/surveys";
import { checkAmbassadorEligibility } from "@/lib/certificates";
import { logAuditEvent } from "@/lib/audit";

const tallySubmitSchema = z.object({
  surveyType: z.enum(["pre_survey", "post_survey"]),
  submissionId: z.string().min(1).max(200),
  formId: z.string().max(120).optional(),
  submittedAt: z.string().max(64).optional(),
  origin: z.string().max(200).optional(),
});

export async function POST(request: Request) {
  if (!verifyCsrfOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  const session = await getServerSession();
  if (!session || session.role !== "ambassador" || !session.ambassadorId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = tallySubmitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid submission payload." },
      { status: 400 }
    );
  }

  const { surveyType, submissionId, formId, submittedAt, origin } = parsed.data;
  const settings = await getSurveySettings();
  const targetSetting = settings[surveyType];

  if (surveyType === "post_survey") {
    if (!targetSetting.is_unlocked) {
      return NextResponse.json(
        { error: "Post Survey is currently locked by the administrator." },
        { status: 403 }
      );
    }

    const preCheck = await checkAmbassadorEligibility(session.ambassadorId);
    if (!preCheck.preCompletedAt) {
      return NextResponse.json(
        { error: "Complete and submit the Pre Survey first to unlock the Post Survey." },
        { status: 403 }
      );
    }

    const supabase = getSupabaseAdmin();
    const { data: submissionRow, error: subErr } = await supabase
      .from("ambassador_submissions")
      .select("id")
      .eq("ambassador_id", session.ambassadorId)
      .maybeSingle();

    if (!subErr && !submissionRow) {
      return NextResponse.json(
        {
          error:
            "Submit your Google Drive Image Link and Gemini Chat Link first to unlock the Post Survey.",
        },
        { status: 403 }
      );
    }
  }

  // Verify the reported iframe origin matches the configured survey URL origin (or Tally)
  if (origin) {
    try {
      const configuredOrigin = new URL(targetSetting.survey_url).origin;
      const reportedOrigin = new URL(origin).origin;
      const isAllowed =
        reportedOrigin === configuredOrigin ||
        reportedOrigin === "https://tally.so" ||
        reportedOrigin.endsWith(".tally.so");

      if (!isAllowed) {
        return NextResponse.json({ error: "Unrecognized survey origin." }, { status: 403 });
      }
    } catch {
      return NextResponse.json({ error: "Invalid survey origin." }, { status: 400 });
    }
  }

  const cleanSubmissionId = `tally_${submissionId.trim()}`;
  const validTimestamp =
    submittedAt && !isNaN(new Date(submittedAt).getTime())
      ? new Date(submittedAt).toISOString()
      : new Date().toISOString();

  const result = await recordVerifiedSurveySubmission({
    email: session.email,
    surveyType,
    responseId: cleanSubmissionId,
    submittedAt: validTimestamp,
  });

  if (!result.recorded && !result.duplicate) {
    return NextResponse.json(
      { error: result.reason || "Could not record survey completion." },
      { status: 404 }
    );
  }

  await logAuditEvent(session.email, "survey_completion_tally_embed", {
    ambassadorId: session.ambassadorId,
    surveyType,
    submissionId: cleanSubmissionId,
    formId: formId || null,
    origin: origin || null,
    duplicate: result.duplicate,
  });

  const eligibility = await checkAmbassadorEligibility(session.ambassadorId);

  return NextResponse.json({
    ok: true,
    recorded: result.recorded,
    duplicate: result.duplicate,
    certificateUnlocked: eligibility.eligible,
  });
}
