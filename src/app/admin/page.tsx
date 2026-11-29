import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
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

  const initialData = await getAdminOverviewData();

  return <AdminDashboardClient initialData={initialData} adminEmail={session.email} />;
}
