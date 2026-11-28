import { getSupabaseAdmin } from "@/lib/supabase";
import { isSupabaseConfigured } from "@/lib/env";

export async function logAuditEvent(
  actorId: string,
  action: string,
  details: Record<string, unknown> = {}
): Promise<void> {
  if (!isSupabaseConfigured()) {
    return;
  }
  try {
    const supabase = getSupabaseAdmin();
    await supabase.from("audit_logs").insert({
      actor_id: actorId,
      action,
      details,
    });
  } catch (err) {
    console.error("[GSA AuditLog] Failed to write audit log:", err);
  }
}
