import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession, verifyCsrfOrigin } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase";
import { checkAmbassadorEligibility } from "@/lib/certificates";
import {
  isValidGeminiChatUrl,
  isValidGoogleDriveUrl,
  syncSubmissionToGoogleSheet,
} from "@/lib/google-sheet-writer";
import { logAuditEvent } from "@/lib/audit";

const submissionSchema = z.object({
  driveLink: z.string().trim().min(10, "Google Drive image URL is required.").max(1000),
  geminiChatLink: z.string().trim().min(10, "Gemini chat URL is required.").max(1000),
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

  const parsed = submissionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid link format." },
      { status: 400 }
    );
  }

  const { driveLink, geminiChatLink } = parsed.data;

  if (!isValidGoogleDriveUrl(driveLink)) {
    return NextResponse.json(
      {
        error:
          "Please enter a valid Google Drive URL starting with https://drive.google.com/ or https://docs.google.com/.",
      },
      { status: 400 }
    );
  }

  if (!isValidGeminiChatUrl(geminiChatLink)) {
    return NextResponse.json(
      {
        error:
          "Please enter a valid Gemini chat share URL starting with https://gemini.google.com/ or https://g.co/.",
      },
      { status: 400 }
    );
  }

  // Must complete Pre Survey first
  const eligibility = await checkAmbassadorEligibility(session.ambassadorId);
  if (!eligibility.preCompletedAt) {
    return NextResponse.json(
      { error: "Complete and submit the Pre Survey first before uploading your links." },
      { status: 403 }
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: ambassador, error: ambErr } = await supabase
    .from("ambassadors")
    .select("id, email, full_name, is_active")
    .eq("id", session.ambassadorId)
    .eq("is_active", true)
    .maybeSingle();

  if (ambErr || !ambassador) {
    return NextResponse.json({ error: "Active ambassador record not found." }, { status: 404 });
  }

  const sheetResult = await syncSubmissionToGoogleSheet({
    email: ambassador.email,
    fullName: ambassador.full_name,
    driveLink,
    geminiChatLink,
  });

  const nowIso = new Date().toISOString();
  const { data: saved, error: saveErr } = await supabase
    .from("ambassador_submissions")
    .upsert(
      {
        ambassador_id: ambassador.id,
        email: ambassador.email,
        full_name: ambassador.full_name,
        drive_link: driveLink,
        gemini_chat_link: geminiChatLink,
        sheet_synced: sheetResult.synced,
        sheet_synced_at: sheetResult.synced ? nowIso : null,
        sheet_sync_error: sheetResult.synced ? null : sheetResult.error || null,
        submitted_at: nowIso,
      },
      { onConflict: "ambassador_id" }
    )
    .select("*")
    .single();

  if (saveErr) {
    if (saveErr.message.includes("ambassador_submissions")) {
      return NextResponse.json(
        {
          error:
            "Submissions table not created yet. Run supabase/migrations/002_ambassador_submissions.sql in Supabase SQL Editor.",
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: `Failed to save submission: ${saveErr.message}` },
      { status: 500 }
    );
  }

  await logAuditEvent(ambassador.email, "ambassador_links_submitted", {
    ambassadorId: ambassador.id,
    sheetSynced: sheetResult.synced,
    updatedRow: sheetResult.updatedRow || null,
    sheetError: sheetResult.error || null,
  });

  return NextResponse.json({
    ok: true,
    submission: {
      driveLink: saved.drive_link,
      geminiChatLink: saved.gemini_chat_link,
      sheetSynced: saved.sheet_synced,
      sheetSyncError: saved.sheet_sync_error,
      submittedAt: saved.submitted_at,
    },
  });
}
