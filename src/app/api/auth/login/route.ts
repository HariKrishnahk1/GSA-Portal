import { NextResponse } from "next/server";
import { z } from "zod";
import {
  attachSessionCookie,
  createSessionToken,
  isValidEmail,
  normalizeEmail,
  verifyCsrfOrigin,
  verifyPassword,
} from "@/lib/auth";
import {
  ConfigError,
  getAdminEmail,
  getAdminPasswordHash,
  isSupabaseConfigured,
} from "@/lib/env";
import { checkRateLimit, getClientIp, resetRateLimit } from "@/lib/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase";
import { ExcelSyncError, syncAmbassadorsFromExcel } from "@/lib/excel";
import { logAuditEvent } from "@/lib/audit";

const loginSchema = z.object({
  email: z.string().min(1, "Email address is required").max(254),
  password: z.string().max(128).optional(),
});

export async function POST(request: Request) {
  if (!verifyCsrfOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid email address." },
      { status: 400 }
    );
  }

  const email = normalizeEmail(parsed.data.email);
  if (!isValidEmail(email)) {
    return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
  }

  const ip = getClientIp(request);
  const ipLimit = checkRateLimit(`login-ip:${ip}`, 30, 15 * 60 * 1000);
  const emailLimit = checkRateLimit(`login:${ip}:${email}`, 12, 15 * 60 * 1000);
  if (!ipLimit.allowed || !emailLimit.allowed) {
    const retryAfter = Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds);
    return NextResponse.json(
      { error: `Too many login attempts. Please wait ${retryAfter} seconds and try again.` },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    );
  }

  const adminEmail = getAdminEmail();

  // --- Special Admin Login Path ---
  if (email === adminEmail) {
    const password = parsed.data.password;
    if (typeof password !== "string" || password.length === 0) {
      return NextResponse.json({
        requiresPassword: true,
        message: "Administrator verification required.",
      });
    }

    let expectedHash: string;
    try {
      expectedHash = getAdminPasswordHash();
    } catch (err) {
      if (err instanceof ConfigError) {
        return NextResponse.json({ error: err.message }, { status: 500 });
      }
      throw err;
    }

    const isValidAdminPassword = await verifyPassword(password, expectedHash);
    if (!isValidAdminPassword) {
      await logAuditEvent(email, "admin_login_failed", { ip });
      return NextResponse.json({ error: "Invalid admin password" }, { status: 401 });
    }

    resetRateLimit(`login:${ip}:${email}`);

    // Sync admin_users table best-effort if Supabase is configured
    if (isSupabaseConfigured()) {
      try {
        const supabase = getSupabaseAdmin();
        await supabase.from("admin_users").upsert(
          {
            email: adminEmail,
            password_hash: expectedHash,
            role: "admin",
          },
          { onConflict: "email" }
        );
      } catch {
        // Non-fatal if DB migration hasn't run yet
      }
    }

    await logAuditEvent(adminEmail, "admin_login_success", { ip });
    const token = createSessionToken({ role: "admin", email: adminEmail, fullName: "Administrator" });
    const response = NextResponse.json({
      ok: true,
      role: "admin",
      redirectTo: "/admin",
    });
    attachSessionCookie(response, token, "admin");
    return response;
  }

  // --- Ambassador Passwordless Login Path (Excel Source of Truth) ---
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        error:
          "Portal database is not configured yet. Please set Supabase environment variables.",
      },
      { status: 503 }
    );
  }

  try {
    await syncAmbassadorsFromExcel({ force: false, actorId: "ambassador-login" });
  } catch (err) {
    const message =
      err instanceof ExcelSyncError
        ? err.message
        : "Failed to synchronize ambassador database from live Excel source.";
    await logAuditEvent(email, "ambassador_login_sync_error", { ip, message });
    return NextResponse.json(
      {
        error: `Unable to verify eligibility from the live Excel database: ${message}`,
      },
      { status: 503 }
    );
  }

  const supabase = getSupabaseAdmin();
  const { data: ambassador, error: queryErr } = await supabase
    .from("ambassadors")
    .select("id, email, full_name, college_name, department, is_active")
    .eq("email", email)
    .eq("is_active", true)
    .maybeSingle();

  if (queryErr) {
    return NextResponse.json(
      { error: "Database lookup failed while verifying your email." },
      { status: 500 }
    );
  }

  if (!ambassador) {
    await logAuditEvent(email, "ambassador_login_denied", { ip });
    return NextResponse.json(
      {
        error:
          "Access Denied! Your email ID is not registered in the Google Student Ambassador database.",
      },
      { status: 403 }
    );
  }

  resetRateLimit(`login:${ip}:${email}`);
  await logAuditEvent(ambassador.email, "ambassador_login_success", {
    ip,
    ambassadorId: ambassador.id,
  });

  const token = createSessionToken({
    role: "ambassador",
    email: ambassador.email,
    ambassadorId: ambassador.id,
    fullName: ambassador.full_name,
  });

  const response = NextResponse.json({
    ok: true,
    role: "ambassador",
    redirectTo: "/dashboard",
  });
  attachSessionCookie(response, token, "ambassador");
  return response;
}
