import { NextResponse } from "next/server";
import { getServerSession, verifyCsrfOrigin } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import type { SessionPayload } from "@/types";

export async function requireAdmin(
  request?: Request
): Promise<{ session: SessionPayload; errorResponse?: never } | { session?: never; errorResponse: NextResponse }> {
  if (request && !verifyCsrfOrigin(request)) {
    return {
      errorResponse: NextResponse.json({ error: "Invalid request origin." }, { status: 403 }),
    };
  }

  const session = await getServerSession();
  if (!session) {
    return {
      errorResponse: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  if (session.role !== "admin") {
    return {
      errorResponse: NextResponse.json(
        { error: "Forbidden: Administrator privileges required." },
        { status: 403 }
      ),
    };
  }

  if (!isSupabaseConfigured()) {
    return {
      errorResponse: NextResponse.json(
        { error: "Supabase database is not configured." },
        { status: 503 }
      ),
    };
  }

  return { session };
}
