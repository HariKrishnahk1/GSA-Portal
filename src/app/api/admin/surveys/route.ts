import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-guard";
import { getSupabaseAdmin } from "@/lib/supabase";
import { logAuditEvent } from "@/lib/audit";
import { getSurveySettings } from "@/lib/surveys";

const updateSurveySchema = z.object({
  surveyType: z.enum(["pre_survey", "post_survey"]),
  isUnlocked: z.boolean().optional(),
  surveyUrl: z.string().url("Survey URL must be a valid HTTP/HTTPS URL.").optional(),
});

export async function PATCH(request: Request) {
  const guard = await requireAdmin(request);
  if (guard.errorResponse) return guard.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = updateSurveySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid survey update." },
      { status: 400 }
    );
  }

  const { surveyType, isUnlocked, surveyUrl } = parsed.data;
  const current = await getSurveySettings();
  const existing = current[surveyType];

  const nextUnlocked =
    surveyType === "pre_survey"
      ? true
      : typeof isUnlocked === "boolean"
        ? isUnlocked
        : existing.is_unlocked;

  const previousUrl = existing.survey_url.trim();
  const nextUrl = surveyUrl ? surveyUrl.trim() : previousUrl;
  const urlChanged = typeof surveyUrl === "string" && nextUrl !== previousUrl;

  const supabase = getSupabaseAdmin();
  const { data: updated, error } = await supabase
    .from("survey_settings")
    .update({
      is_unlocked: nextUnlocked,
      survey_url: nextUrl,
    })
    .eq("survey_type", surveyType)
    .select("*")
    .single();

  if (error) {
    return NextResponse.json({ error: `Update failed: ${error.message}` }, { status: 500 });
  }

  let resetCompletionsCount = 0;
  let resetCertificatesCount = 0;

  // Whenever a survey link is changed, reset completions for that survey and re-lock certificates
  if (urlChanged) {
    const { data: deletedCompletions, error: compDelErr } = await supabase
      .from("survey_completions")
      .delete()
      .eq("survey_type", surveyType)
      .select("id");

    if (compDelErr) {
      return NextResponse.json(
        { error: `Survey URL saved, but failed to reset completions: ${compDelErr.message}` },
        { status: 500 }
      );
    }
    resetCompletionsCount = (deletedCompletions || []).length;

    const { data: deletedCerts, error: certDelErr } = await supabase
      .from("certificates")
      .delete()
      .not("id", "is", null)
      .select("id");

    if (certDelErr) {
      return NextResponse.json(
        { error: `Survey completions reset, but failed to reset certificates: ${certDelErr.message}` },
        { status: 500 }
      );
    }
    resetCertificatesCount = (deletedCerts || []).length;

    await logAuditEvent(guard.session.email, "survey_completions_reset_on_url_change", {
      surveyType,
      previousUrl,
      newUrl: nextUrl,
      resetCompletionsCount,
      resetCertificatesCount,
    });
  } else {
    await logAuditEvent(guard.session.email, "survey_settings_updated", {
      surveyType,
      isUnlocked: nextUnlocked,
      surveyUrl: nextUrl,
    });
  }

  return NextResponse.json({
    ok: true,
    setting: updated,
    resetPerformed: urlChanged,
    resetCompletionsCount,
    resetCertificatesCount,
  });
}
