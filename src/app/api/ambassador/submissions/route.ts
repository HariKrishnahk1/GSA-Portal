import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession, verifyCsrfOrigin } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase";
import { checkAmbassadorEligibility } from "@/lib/certificates";
import {
  isGoogleSheetWriteConfigured,
  isValidGeminiChatUrl,
  isValidLyriaChatUrl,
  syncSubmissionToGoogleSheet,
  verifyPublicGoogleDoc,
  verifyPublicGoogleDriveImage,
  verifyPublicGoogleDriveMp3,
} from "@/lib/google-sheet-writer";
import { upsertSubmissionRecord } from "@/lib/submissions-store";
import { logAuditEvent } from "@/lib/audit";

const submissionSchema = z.object({
  geminiPlan2027Link: z
    .string()
    .trim()
    .min(10, "Gemini chat link for your 2027 plan is required.")
    .max(1000),
  generatedImageDriveLink: z
    .string()
    .trim()
    .min(10, "Public Google Drive link for the generated image is required.")
    .max(1000),
  googleDocsPublicLink: z
    .string()
    .trim()
    .min(10, "Public AI-generated Google Docs link is required.")
    .max(1000),
  lyriaChatLink: z
    .string()
    .trim()
    .min(10, "Lyria chat conversation link is required.")
    .max(1000),
  lyriaMp3DriveLink: z
    .string()
    .trim()
    .min(10, "Public Google Drive link for the Lyria .mp3 file is required.")
    .max(1000),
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

  const {
    geminiPlan2027Link,
    generatedImageDriveLink,
    googleDocsPublicLink,
    lyriaChatLink,
    lyriaMp3DriveLink,
  } = parsed.data;

  if (!isValidGeminiChatUrl(geminiPlan2027Link)) {
    return NextResponse.json(
      {
        error:
          "Please enter a valid Gemini chat share URL for your 2027 plan (for example https://share.gemini.google/... or https://gemini.google.com/share/...).",
      },
      { status: 400 }
    );
  }

  if (!isValidLyriaChatUrl(lyriaChatLink)) {
    return NextResponse.json(
      {
        error:
          "Please enter a valid Lyria chat conversation URL (for example https://share.gemini.google/..., https://gemini.google.com/..., or https://labs.google/...).",
      },
      { status: 400 }
    );
  }

  // Verify public accessibility for Generated Image (Drive), AI Google Docs, and Lyria MP3 (Drive)
  const [imageCheck, docsCheck, mp3Check] = await Promise.all([
    verifyPublicGoogleDriveImage(generatedImageDriveLink),
    verifyPublicGoogleDoc(googleDocsPublicLink),
    verifyPublicGoogleDriveMp3(lyriaMp3DriveLink),
  ]);

  if (!imageCheck.ok) {
    return NextResponse.json(
      { error: imageCheck.error || "Generated image in Google Drive must be shared in Public format." },
      { status: 400 }
    );
  }

  if (!docsCheck.ok) {
    return NextResponse.json(
      { error: docsCheck.error || "Google Docs link must be shared in Public format." },
      { status: 400 }
    );
  }

  if (!mp3Check.ok) {
    return NextResponse.json(
      { error: mp3Check.error || "Google Drive Lyria .mp3 file must be shared in Public format." },
      { status: 400 }
    );
  }

  const eligibility = await checkAmbassadorEligibility(session.ambassadorId);
  const preCompleted = Boolean(eligibility.preCompletedAt);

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

  const writeConfigured = await isGoogleSheetWriteConfigured();
  const sheetResult = writeConfigured
    ? await syncSubmissionToGoogleSheet({
        email: ambassador.email,
        fullName: ambassador.full_name,
        geminiPlan2027Link,
        generatedImageDriveLink,
        googleDocsPublicLink,
        lyriaChatLink,
        lyriaMp3DriveLink,
      })
    : { synced: false };

  const nowIso = new Date().toISOString();
  const saved = await upsertSubmissionRecord({
    ambassador_id: ambassador.id,
    email: ambassador.email,
    full_name: ambassador.full_name,
    gemini_plan_2027_link: geminiPlan2027Link,
    generated_image_drive_link: generatedImageDriveLink,
    google_docs_public_link: googleDocsPublicLink,
    lyria_chat_link: lyriaChatLink,
    lyria_mp3_drive_link: lyriaMp3DriveLink,
    sheet_synced: sheetResult.synced,
    sheet_synced_at: sheetResult.synced ? nowIso : null,
    sheet_sync_error: sheetResult.synced ? null : sheetResult.error || null,
    submitted_at: nowIso,
  });

  await logAuditEvent(ambassador.email, "ambassador_links_submitted", {
    ambassadorId: ambassador.id,
    sheetSynced: sheetResult.synced,
    updatedRow: sheetResult.updatedRow || null,
    sheetError: sheetResult.error || null,
  });

  return NextResponse.json({
    ok: true,
    preCompleted,
    submission: {
      geminiPlan2027Link: saved.gemini_plan_2027_link,
      generatedImageDriveLink: saved.generated_image_drive_link,
      googleDocsPublicLink: saved.google_docs_public_link,
      lyriaChatLink: saved.lyria_chat_link,
      lyriaMp3DriveLink: saved.lyria_mp3_drive_link,
      sheetSynced: saved.sheet_synced,
      sheetSyncError: saved.sheet_sync_error,
      submittedAt: saved.submitted_at,
    },
  });
}
