import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-guard";
import { getCertificateConfig } from "@/lib/certificates";
import { getCertificateBucket } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireAdmin();
  if (guard.errorResponse) return guard.errorResponse;

  const config = await getCertificateConfig();
  if (!config.templatePath || !config.templateMimeType) {
    return NextResponse.json({ error: "No certificate template uploaded." }, { status: 404 });
  }

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.storage
    .from(getCertificateBucket())
    .download(config.templatePath);

  if (error || !data) {
    return NextResponse.json(
      { error: `Failed to fetch template: ${error?.message || "Missing"}` },
      { status: 404 }
    );
  }

  const buf = await data.arrayBuffer();
  return new NextResponse(buf, {
    status: 200,
    headers: {
      "Content-Type": config.templateMimeType,
      "Cache-Control": "no-store",
    },
  });
}
