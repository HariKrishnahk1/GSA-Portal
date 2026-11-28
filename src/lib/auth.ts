import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getAppUrl, getSessionSecret } from "@/lib/env";
import type { SessionPayload, UserRole } from "@/types";

export const SESSION_COOKIE_NAME = "gsa_session";

const ADMIN_SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours
const AMBASSADOR_SESSION_TTL_SECONDS = 24 * 60 * 60; // 24 hours

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Verifies a plaintext password against either an `scrypt:<salt>:<hex>` hash,
 * a legacy `scrypt$<salt>$<hex>` hash, or a standard bcrypt `$2a$` / `$2b$` / `$2y$` hash.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!password || !storedHash) {
    return false;
  }

  if (storedHash.startsWith("scrypt:") || storedHash.startsWith("scrypt$")) {
    const sep = storedHash.startsWith("scrypt:") ? ":" : "$";
    const parts = storedHash.split(sep);
    if (parts.length !== 3) {
      return false;
    }
    const [, salt, expectedHex] = parts;
    if (!salt || !expectedHex) {
      return false;
    }
    const derived = crypto.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, "hex");
    if (derived.length !== expectedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(derived, expectedBuf);
  }

  if (storedHash.startsWith("$2")) {
    return bcrypt.compare(password, storedHash);
  }

  return false;
}

function toBase64Url(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64url");
}

function signHmac(data: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(data).digest("base64url");
}

export function createSessionToken(params: {
  role: UserRole;
  email: string;
  ambassadorId?: string;
  fullName?: string;
}): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const ttl = params.role === "admin" ? ADMIN_SESSION_TTL_SECONDS : AMBASSADOR_SESSION_TTL_SECONDS;

  const payload: SessionPayload = {
    role: params.role,
    email: normalizeEmail(params.email),
    ambassadorId: params.ambassadorId,
    fullName: params.fullName,
    iat: nowSec,
    exp: nowSec + ttl,
  };

  const payloadB64 = toBase64Url(JSON.stringify(payload));
  const signature = signHmac(payloadB64, getSessionSecret());
  return `${payloadB64}.${signature}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token || typeof token !== "string") {
    return null;
  }
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) {
    return null;
  }

  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  if (!payloadB64 || !sigB64) {
    return null;
  }

  let secret: string;
  try {
    secret = getSessionSecret();
  } catch {
    return null;
  }

  const expectedSig = signHmac(payloadB64, secret);
  const sigBuf = Buffer.from(sigB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const raw = Buffer.from(payloadB64, "base64url").toString("utf8");
    const parsed = JSON.parse(raw) as SessionPayload;
    const nowSec = Math.floor(Date.now() / 1000);

    if (!parsed || !parsed.role || !parsed.email || typeof parsed.exp !== "number") {
      return null;
    }
    if (parsed.exp <= nowSec) {
      return null;
    }
    if (parsed.role !== "admin" && parsed.role !== "ambassador") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function attachSessionCookie(response: NextResponse, token: string, role: UserRole): void {
  const maxAge = role === "admin" ? ADMIN_SESSION_TTL_SECONDS : AMBASSADOR_SESSION_TTL_SECONDS;
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function getServerSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

/**
 * Validates Origin/Referer for browser state-changing requests (CSRF protection).
 */
export function verifyCsrfOrigin(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }

  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");

  const allowedOrigins = new Set<string>();
  if (host) {
    allowedOrigins.add(`https://${host}`);
    allowedOrigins.add(`http://${host}`);
  }
  try {
    const appOrigin = new URL(getAppUrl()).origin;
    allowedOrigins.add(appOrigin);
  } catch {
    // ignore malformed NEXT_PUBLIC_APP_URL
  }

  if (origin) {
    return allowedOrigins.has(origin);
  }
  if (referer) {
    try {
      return allowedOrigins.has(new URL(referer).origin);
    } catch {
      return false;
    }
  }

  // Non-browser curl/API calls without Origin or Referer in dev are allowed if no browser origin mismatch,
  // while browser requests always attach Origin or Referer on POST/PUT/PATCH/DELETE.
  return true;
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}
