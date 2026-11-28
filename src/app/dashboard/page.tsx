import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/env";
import { getAmbassadorDashboardPayload } from "@/lib/surveys";
import { AmbassadorDashboardClient } from "@/components/AmbassadorDashboardClient";

export const dynamic = "force-dynamic";

export default async function AmbassadorDashboardPage() {
  const session = await getServerSession();
  if (!session) {
    redirect("/");
  }
  if (session.role === "admin") {
    redirect("/admin");
  }
  if (!session.ambassadorId || !isSupabaseConfigured()) {
    redirect("/");
  }

  const initialData = await getAmbassadorDashboardPayload(session.ambassadorId);
  if (!initialData) {
    redirect("/");
  }

  return <AmbassadorDashboardClient initialData={initialData} />;
}
