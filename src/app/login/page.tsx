import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/auth";
import { LoginForm } from "@/components/LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const session = await getServerSession();
  if (session?.role === "admin") {
    redirect("/admin");
  }
  if (session?.role === "ambassador") {
    redirect("/dashboard");
  }

  return <LoginForm />;
}
