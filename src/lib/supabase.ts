import dns from "node:dns";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseServiceRoleKey, getSupabaseUrl } from "@/lib/env";

// Prefer IPv4 to avoid intermittent Node fetch failures on NAT64/IPv6-only routes
try {
  dns.setDefaultResultOrder("ipv4first");
} catch {
  // Ignore in environments where setDefaultResultOrder is unavailable
}

let cachedClient: SupabaseClient | null = null;
let cachedUrl = "";
let cachedKey = "";

/**
 * Returns a server-only Supabase client authenticated with SUPABASE_SERVICE_ROLE_KEY.
 * Never import this module from client components.
 */
export function getSupabaseAdmin(): SupabaseClient {
  const url = getSupabaseUrl();
  const key = getSupabaseServiceRoleKey();

  if (!cachedClient || cachedUrl !== url || cachedKey !== key) {
    cachedClient = createClient(url, key, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
    cachedUrl = url;
    cachedKey = key;
  }

  return cachedClient;
}

/**
 * Fetches all rows across Supabase PostgREST's 1,000-row default page cap
 * using deterministic `.range(from, to)` pagination.
 */
export async function fetchAllRows<T = Record<string, unknown>>(
  fetchPage: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  pageSize = 1000
): Promise<T[]> {
  const all: T[] = [];
  let from = 0;

  while (true) {
    const to = from + pageSize - 1;
    const { data, error } = await fetchPage(from, to);
    if (error) {
      throw new Error(error.message);
    }
    const batch = data || [];
    all.push(...batch);
    if (batch.length === 0 || batch.length < pageSize) {
      break;
    }
    from += batch.length;
  }

  return all;
}
