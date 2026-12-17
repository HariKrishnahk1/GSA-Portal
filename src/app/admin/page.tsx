import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/auth";
import { getSupabaseUrl, isSupabaseConfigured } from "@/lib/env";
import { getAdminOverviewData } from "@/lib/admin-data";
import { AdminDashboardClient } from "@/components/AdminDashboardClient";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const session = await getServerSession();
  if (!session) {
    redirect("/");
  }
  if (session.role !== "admin") {
    redirect("/dashboard");
  }

  if (!isSupabaseConfigured()) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-lg rounded-2xl border border-amber-200 bg-white p-6 shadow-md">
          <h1 className="text-lg font-bold text-[#202124]">Supabase Configuration Required</h1>
          <p className="mt-2 text-sm text-[#5f6368]">
            You are signed in as Administrator ({session.email}), but{" "}
            <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>SUPABASE_SERVICE_ROLE_KEY</code> are
            not configured yet. Please configure Supabase and run the SQL migration in{" "}
            <code>supabase/migrations/001_initial_schema.sql</code>.
          </p>
        </div>
      </div>
    );
  }

  try {
    const initialData = await getAdminOverviewData();
    return <AdminDashboardClient initialData={initialData} adminEmail={session.email} />;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown database connection error";
    const causeMsg =
      err instanceof Error && err.cause instanceof Error ? ` (${err.cause.message})` : "";
    let targetHost = "unknown";
    try {
      targetHost = new URL(getSupabaseUrl()).host;
    } catch {
      targetHost = "invalid URL";
    }
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-lg rounded-2xl border border-red-200 bg-white p-6 shadow-md space-y-3">
          <h1 className="text-lg font-bold text-[#b3261e]">Unable to Connect to Supabase</h1>
          <p className="text-sm text-[#5f6368]">
            Signed in as Administrator (<strong>{session.email}</strong>), but the database request
            to <code>{targetHost}</code> failed:
          </p>
          <pre className="overflow-x-auto rounded-xl bg-red-50 p-3 text-xs text-[#b3261e]">
            {message}
            {causeMsg}
          </pre>
          <p className="text-xs text-[#5f6368]">
            Verify that your Supabase project is active (not paused or deleted) and that{" "}
            <code>NEXT_PUBLIC_SUPABASE_URL</code>, <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, and{" "}
            <code>SUPABASE_SERVICE_ROLE_KEY</code> in <code>.env.local</code> (or Render) match your
            active project.
          </p>
        </div>
      </div>
    );
  }
}
