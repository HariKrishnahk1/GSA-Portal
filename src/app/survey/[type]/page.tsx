import { redirect, notFound } from "next/navigation";
import { getServerSession } from "@/lib/auth";
import { getPublicPortalMeta, isSupabaseConfigured } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase";
import { getSurveySettings } from "@/lib/surveys";
import { EmbeddedSurveyClient } from "@/components/EmbeddedSurveyClient";

export const dynamic = "force-dynamic";

export default async function EmbeddedSurveyPage({
  params,
}: {
  params: Promise<{ type: string }>;
}) {
  const { type } = await params;
  if (type !== "pre" && type !== "post") {
    notFound();
  }

  const session = await getServerSession();
  if (!session) {
    redirect("/");
  }
  if (session.role === "admin") {
    redirect("/admin");
  }
  if (!session.ambassadorId || !isSupabaseConfigured()) {
    redirect("/");
  }

  const supabase = getSupabaseAdmin();
  const [{ data: ambassador }, surveySettings, { data: preCompletion }, submissionRes] =
    await Promise.all([
      supabase
        .from("ambassadors")
        .select("id, email, is_active")
        .eq("id", session.ambassadorId)
        .eq("is_active", true)
        .maybeSingle(),
      getSurveySettings(),
      supabase
        .from("survey_completions")
        .select("id")
        .eq("ambassador_id", session.ambassadorId)
        .eq("survey_type", "pre_survey")
        .eq("status", "completed")
        .maybeSingle(),
      supabase
        .from("ambassador_submissions")
        .select("id")
        .eq("ambassador_id", session.ambassadorId)
        .maybeSingle(),
    ]);

  if (!ambassador) {
    redirect("/");
  }

  const hasSubmission = !submissionRes.error && Boolean(submissionRes.data);

  // Post Survey requires Admin window open, Pre Survey completed, AND Drive/Gemini links submitted
  if (type === "post" && (!surveySettings.post_survey.is_unlocked || !preCompletion || !hasSubmission)) {
    redirect("/dashboard");
  }

  const surveyUrl =
    type === "post"
      ? surveySettings.post_survey.survey_url
      : surveySettings.pre_survey.survey_url;

  const portalMeta = getPublicPortalMeta();

  return (
    <EmbeddedSurveyClient
      surveyType={type}
      surveyUrl={surveyUrl}
      gid={portalMeta.ambassadorGid}
      supportEmail={portalMeta.ambassadorSupportEmail}
      ambassadorEmail={ambassador.email}
    />
  );
}
