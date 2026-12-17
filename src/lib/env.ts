import crypto from "node:crypto";

let ephemeralDevSecret: string | null = null;

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

export function getSupabaseUrl(): string {
  let val = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  val = val.replace(/^NEXT_PUBLIC_SUPABASE_URL\s*=\s*/i, "").trim();
  val = val.replace(/^["']+|["']+$/g, "").trim();
  if (!val) {
    throw new ConfigError("NEXT_PUBLIC_SUPABASE_URL is not configured.");
  }
  if (/^[a-z0-9-]+\.supabase\.co(\/.*)?$/i.test(val)) {
    val = `https://${val}`;
  }
  const dashboardMatch = val.match(/^https?:\/\/supabase\.com\/dashboard\/project\/([a-z0-9]+)/i);
  if (dashboardMatch) {
    return `https://${dashboardMatch[1]}.supabase.co`;
  }
  try {
    const parsed = new URL(val);
    if (parsed.hostname.endsWith(".supabase.co") || parsed.pathname.startsWith("/rest/")) {
      return parsed.origin;
    }
  } catch {
    // Fall back to trimmed string
  }
  return val.replace(/\/+$/, "");
}

export function getSupabaseServiceRoleKey(): string {
  let val = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  val = val.replace(/^SUPABASE_SERVICE_ROLE_KEY\s*=\s*/i, "").trim();
  val = val.replace(/^["']+|["']+$/g, "").trim();
  if (!val) {
    throw new ConfigError("SUPABASE_SERVICE_ROLE_KEY is not configured.");
  }
  return val;
}

const DEFAULT_ADMIN_EMAILS = [
  "harikrishnadk2007@gmail.com",
  "dkharikrishna2007@gmail.com",
];

export function getAdminEmails(): string[] {
  const configured = [process.env.ADMIN_EMAIL || "", process.env.ADMIN_EMAILS || ""]
    .join(",")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  return Array.from(new Set([...DEFAULT_ADMIN_EMAILS, ...configured]));
}

export function getAdminEmail(): string {
  return getAdminEmails()[0];
}

export function isAdminEmail(email: string): boolean {
  return getAdminEmails().includes(email.trim().toLowerCase());
}

export function getAdminPasswordHash(): string {
  const val = process.env.ADMIN_PASSWORD_HASH?.trim();
  if (!val) {
    throw new ConfigError(
      "ADMIN_PASSWORD_HASH is not configured. Generate one with `node scripts/hash-password.mjs \"0221\"`."
    );
  }
  return val;
}

export function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new ConfigError("SESSION_SECRET must be configured with at least 16 characters in production.");
  }
  if (!ephemeralDevSecret) {
    ephemeralDevSecret = crypto.randomBytes(32).toString("hex");
    console.warn(
      "[GSA] Warning: SESSION_SECRET not set. Using an ephemeral development secret (sessions reset on restart)."
    );
  }
  return ephemeralDevSecret;
}

export function getExcelCacheTtlMs(): number {
  const seconds = Number(process.env.EXCEL_CACHE_TTL_SECONDS || "300");
  if (!Number.isFinite(seconds) || seconds < 0) {
    return 300_000;
  }
  return seconds * 1000;
}

export function getWebhookSecret(): string {
  const val = process.env.GOOGLE_WEBHOOK_SECRET?.trim();
  if (!val) {
    throw new ConfigError("GOOGLE_WEBHOOK_SECRET is not configured.");
  }
  return val;
}

export function getCertificateBucket(): string {
  return (process.env.CERTIFICATE_STORAGE_BUCKET || "gsa-certificates").trim();
}

export function getAppUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").trim().replace(/\/+$/, "");
}

export function getPublicPortalMeta() {
  return {
    ambassadorGid: (process.env.NEXT_PUBLIC_AMBASSADOR_GID || "12240").trim(),
    ambassadorSupportEmail: (
      process.env.NEXT_PUBLIC_AMBASSADOR_SUPPORT_EMAIL || "harikrishnadk2007@gmail.com"
    ).trim(),
  };
}
