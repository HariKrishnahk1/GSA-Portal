import { NextResponse } from "next/server";
import { clearSessionCookie, getServerSession, verifyCsrfOrigin } from "@/lib/auth";
import { logAuditEvent } from "@/lib/audit";

export async function POST(request: Request) {
  if (!verifyCsrfOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  const session = await getServerSession();
  if (session) {
    await logAuditEvent(session.email, "logout", { role: session.role });
  }

  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response);
  return response;
}
