import { NextResponse } from "next/server";
import { z } from "zod";
import { timingSafeEqualStrings } from "@/lib/auth";
import { ConfigError, getWebhookSecret, isSupabaseConfigured } from "@/lib/env";
import { recordVerifiedSurveySubmission } from "@/lib/surveys";

const webhookSchema = z.object({
  email: z.string().min(3).max(254),
  surveyType: z.enum(["pre_survey", "post_survey"]),
  responseId: z.string().min(1).max(256),
  submittedAt: z.string().min(1).max(64),
});

export async function POST(request: Request) {
  let expectedSecret: string;
  try {
    expectedSecret = getWebhookSecret();
  } catch (err) {
    if (err instanceof ConfigError) {
      return NextResponse.json({ error: err.message }, { status: 500 });
    }
    throw err;
  }

  const headerSecret =
    request.headers.get("x-webhook-secret") ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    "";

  if (!headerSecret || !timingSafeEqualStrings(headerSecret, expectedSecret)) {
    return NextResponse.json({ error: "Invalid webhook secret." }, { status: 401 });
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Database is not configured." }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = webhookSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const result = await recordVerifiedSurveySubmission(parsed.data);
    if (!result.recorded && !result.duplicate) {
      return NextResponse.json(
        { ok: false, recorded: false, reason: result.reason },
        { status: 404 }
      );
    }

    return NextResponse.json({
      ok: true,
      recorded: result.recorded,
      duplicate: result.duplicate,
      reason: result.reason || "Verified survey completion saved.",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to process webhook." },
      { status: 500 }
    );
  }
}
