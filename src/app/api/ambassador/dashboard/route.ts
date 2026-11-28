import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { getAmbassadorDashboardPayload } from "@/lib/surveys";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getServerSession();
  if (!session || session.role !== "ambassador" || !session.ambassadorId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Database not configured." }, { status: 503 });
  }

  const payload = await getAmbassadorDashboardPayload(session.ambassadorId);
  if (!payload) {
    return NextResponse.json(
      { error: "Ambassador account is inactive or no longer in the Excel database." },
      { status: 403 }
    );
  }

  return NextResponse.json(payload);
}
