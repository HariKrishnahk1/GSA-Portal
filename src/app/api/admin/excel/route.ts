import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin-guard";
import {
  ExcelSyncError,
  getConfiguredExcelUrl,
  getLastExcelSyncStats,
  setConfiguredExcelUrl,
  syncAmbassadorsFromExcel,
} from "@/lib/excel";

const updateUrlSchema = z.object({
  url: z.string().url("Please enter a valid HTTP or HTTPS URL."),
});

export async function GET() {
  const guard = await requireAdmin();
  if (guard.errorResponse) return guard.errorResponse;

  const [url, stats] = await Promise.all([
    getConfiguredExcelUrl(),
    getLastExcelSyncStats(),
  ]);

  return NextResponse.json({
    configuredUrl: url,
    stats,
  });
}

export async function PUT(request: Request) {
  const guard = await requireAdmin(request);
  if (guard.errorResponse) return guard.errorResponse;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = updateUrlSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid Excel URL." },
      { status: 400 }
    );
  }

  try {
    await setConfiguredExcelUrl(parsed.data.url, guard.session.email);
    return NextResponse.json({ ok: true, configuredUrl: parsed.data.url.trim() });
  } catch (err) {
    if (err instanceof ExcelSyncError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return NextResponse.json({ error: "Failed to save Excel URL." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const guard = await requireAdmin(request);
  if (guard.errorResponse) return guard.errorResponse;

  try {
    const stats = await syncAmbassadorsFromExcel({
      force: true,
      actorId: guard.session.email,
    });
    return NextResponse.json({ ok: true, stats });
  } catch (err) {
    const message = err instanceof ExcelSyncError ? err.message : "Excel sync failed.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
