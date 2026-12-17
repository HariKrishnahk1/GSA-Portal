import crypto from "node:crypto";
import { describe, expect, it, beforeEach } from "vitest";
import {
  createSessionToken,
  isValidEmail,
  normalizeEmail,
  timingSafeEqualStrings,
  verifyPassword,
  verifySessionToken,
} from "@/lib/auth";
import { checkRateLimit, resetRateLimit } from "@/lib/rate-limit";
import { getSupabaseUrl } from "@/lib/env";

describe("auth utilities", () => {
  beforeEach(() => {
    process.env.SESSION_SECRET = "0123456789abcdef0123456789abcdef";
  });

  it("normalizes and validates email addresses", () => {
    expect(normalizeEmail("  Student.User@College.EDU  ")).toBe("student.user@college.edu");
    expect(isValidEmail("student@example.com")).toBe(true);
    expect(isValidEmail("not-an-email")).toBe(false);
  });

  it("verifies scrypt password hashes (both colon and legacy dollar formats) securely", async () => {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync("0221", salt, 64).toString("hex");
    const colonHash = `scrypt:${salt}:${derived}`;
    const dollarHash = `scrypt$${salt}$${derived}`;

    expect(await verifyPassword("0221", colonHash)).toBe(true);
    expect(await verifyPassword("0222", colonHash)).toBe(false);
    expect(await verifyPassword("0221", dollarHash)).toBe(true);
    expect(await verifyPassword("", colonHash)).toBe(false);
  });

  it("signs and verifies session tokens and rejects tampered tokens", () => {
    const token = createSessionToken({
      role: "ambassador",
      email: "ambassador@example.com",
      ambassadorId: "11111111-1111-1111-1111-111111111111",
      fullName: "Test Ambassador",
    });

    const decoded = verifySessionToken(token);
    expect(decoded).not.toBeNull();
    expect(decoded?.role).toBe("ambassador");
    expect(decoded?.email).toBe("ambassador@example.com");

    const tampered = `${token.slice(0, -2)}xx`;
    expect(verifySessionToken(tampered)).toBeNull();
  });

  it("compares webhook secrets safely", () => {
    expect(timingSafeEqualStrings("secret-123", "secret-123")).toBe(true);
    expect(timingSafeEqualStrings("secret-123", "secret-124")).toBe(false);
    expect(timingSafeEqualStrings("short", "much-longer")).toBe(false);
  });

  it("enforces login rate limiting", () => {
    const key = "test-rate-key";
    resetRateLimit(key);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    const blocked = checkRateLimit(key, 2, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    resetRateLimit(key);
  });

  it("normalizes common NEXT_PUBLIC_SUPABASE_URL paste formats", () => {
    const prev = process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.NEXT_PUBLIC_SUPABASE_URL = ' "wakbxoigfgjqgxdhlypp.supabase.co/rest/v1" ';
    expect(getSupabaseUrl()).toBe("https://wakbxoigfgjqgxdhlypp.supabase.co");
    process.env.NEXT_PUBLIC_SUPABASE_URL = "NEXT_PUBLIC_SUPABASE_URL=https://wakbxoigfgjqgxdhlypp.supabase.co";
    expect(getSupabaseUrl()).toBe("https://wakbxoigfgjqgxdhlypp.supabase.co");
    process.env.NEXT_PUBLIC_SUPABASE_URL = prev;
  });
});
