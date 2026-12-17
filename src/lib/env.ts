import crypto from "node:crypto";

let ephemeralDevSecret: string | null = null;

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

/**
 * Reads environment variables dynamically at runtime so Next.js does not inline
 * NEXT_PUBLIC_* values into server bundles at build time.
 */
function readRuntimeEnv(key: string): string {
  const env = process.env as Record<string, string | undefined>;
  return (env[key] || "").trim();
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    (readRuntimeEnv("SUPABASE_URL") || readRuntimeEnv("NEXT_PUBLIC_SUPABASE_URL")) &&
      readRuntimeEnv("SUPABASE_SERVICE_ROLE_KEY")
  );
}

export function getSupabaseUrl(): string {
  let val = readRuntimeEnv("SUPABASE_URL") || readRuntimeEnv("NEXT_PUBLIC_SUPABASE_URL");
  val = val.replace(/^(SUPABASE_URL|NEXT_PUBLIC_SUPABASE_URL)\s*=\s*/i, "").trim();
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
  let val = readRuntimeEnv("SUPABASE_SERVICE_ROLE_KEY");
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
  const configured = [readRuntimeEnv("ADMIN_EMAIL"), readRuntimeEnv("ADMIN_EMAILS")]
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
  const val = readRuntimeEnv("ADMIN_PASSWORD_HASH");
  if (!val) {
    throw new ConfigError(
      "ADMIN_PASSWORD_HASH is not configured. Generate one with `node scripts/hash-password.mjs \"0221\"`."
    );
  }
  return val;
}

export function getSessionSecret(): string {
  const envSecret = readRuntimeEnv("SESSION_SECRET");
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  if (readRuntimeEnv("NODE_ENV") === "production") {
    throw new ConfigError(
      "SESSION_SECRET must be configured with at least 16 characters in production."
    );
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
  const seconds = Number(readRuntimeEnv("EXCEL_CACHE_TTL_SECONDS") || "300");
  if (!Number.isFinite(seconds) || seconds < 0) {
    return 300_000;
  }
  return seconds * 1000;
}

export function getWebhookSecret(): string {
  const val = readRuntimeEnv("GOOGLE_WEBHOOK_SECRET");
  if (!val) {
    throw new ConfigError("GOOGLE_WEBHOOK_SECRET is not configured.");
  }
  return val;
}

export function getCertificateBucket(): string {
  return readRuntimeEnv("CERTIFICATE_STORAGE_BUCKET") || "gsa-certificates";
}

export function getAppUrl(): string {
  return (readRuntimeEnv("NEXT_PUBLIC_APP_URL") || "http://localhost:3000").replace(/\/+$/, "");
}

export function getPublicPortalMeta() {
  return {
    ambassadorGid: readRuntimeEnv("NEXT_PUBLIC_AMBASSADOR_GID") || "12240",
    ambassadorSupportEmail:
      readRuntimeEnv("NEXT_PUBLIC_AMBASSADOR_SUPPORT_EMAIL") || "harikrishnadk2007@gmail.com",
  };
}
