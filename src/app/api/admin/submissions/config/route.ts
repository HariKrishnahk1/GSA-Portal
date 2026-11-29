import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-guard";
import { saveSheetWriterConfig } from "@/lib/google-sheet-writer";
import { logAuditEvent } from "@/lib/audit";

const writerConfigSchema = z.object({
  webhookUrl: z
    .string()
    .trim()
    .url("Enter a valid Google Apps Script Web App URL (https://script.google.com/...)."),
  writeSecret: z.string().trim().min(4, "Write secret must be at least 4 characters.").max(200),
});

export async function PUT(request: Request) {
  const guard = await requireAdmin(request);
  if (guard.errorResponse) return guard.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = writerConfigSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid Google Sheet writer settings." },
      { status: 400 }
    );
  }

  try {
    await saveSheetWriterConfig(parsed.data);
    await logAuditEvent(guard.session.email, "google_sheet_writer_configured", {
      host: new URL(parsed.data.webhookUrl).host,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save configuration." },
      { status: 500 }
    );
  }
}
