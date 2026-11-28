"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, KeyRound, Loader2, Mail, Shield } from "lucide-react";
import { GsaHeroBanner, GsaLogo, GsaTopHeader } from "@/components/GsaBranding";

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [requiresPassword, setRequiresPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Please enter your email address.");
      return;
    }

    if (requiresPassword && !password) {
      setError("Please enter your admin password.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail,
          ...(requiresPassword ? { password } : {}),
        }),
      });

      const data = (await response.json()) as {
        requiresPassword?: boolean;
        ok?: boolean;
        redirectTo?: string;
        error?: string;
      };

      if (data.requiresPassword) {
        setRequiresPassword(true);
        setLoading(false);
        return;
      }

      if (!response.ok || !data.ok) {
        setError(data.error || "Sign in failed. Please check your details and try again.");
        setLoading(false);
        return;
      }

      router.push(data.redirectTo || "/dashboard");
      router.refresh();
    } catch {
      setError("Network error while connecting to the portal. Please try again.");
      setLoading(false);
    }
  };

  const handleResetEmail = () => {
    setRequiresPassword(false);
    setPassword("");
    setError(null);
  };

  return (
    <div className="min-h-screen flex flex-col">
      <GsaTopHeader subtitle="Ambassador Portal" rightBadgeText="2026 Cohort" />
      <GsaHeroBanner title="Google Student Ambassador 2026" compact />

      <main className="flex-1 flex items-start justify-center px-4 py-10 sm:py-14">
        <div className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_10px_40px_rgba(15,23,42,0.07)] sm:p-8">
          <div className="flex flex-col items-center text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50/90 border border-blue-100">
              <GsaLogo className="h-9 w-9" />
            </div>
            <h2 className="text-xl font-bold tracking-tight text-[#202124]">
              Google Student Ambassador 2026
            </h2>
            <p className="mt-1 text-sm font-medium text-[#5f6368]">Ambassador Portal</p>
          </div>

          <form onSubmit={handleSubmit} className="mt-7 space-y-4">
            <div>
              <label
                htmlFor="email"
                className="block text-xs font-semibold uppercase tracking-wide text-[#5f6368]"
              >
                Email Address
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5f6368]" />
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  disabled={requiresPassword || loading}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your registered email ID"
                  className="w-full rounded-xl border border-slate-300 bg-white py-3 pl-10 pr-4 text-sm text-[#202124] placeholder:text-slate-400 transition focus:border-[#1a73e8] focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:bg-slate-50 disabled:text-slate-500"
                />
              </div>
            </div>

            {requiresPassword && (
              <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1a73e8]">
                    <Shield className="h-3.5 w-3.5" />
                    Administrator Authentication
                  </span>
                  <button
                    type="button"
                    onClick={handleResetEmail}
                    className="text-xs font-semibold text-[#5f6368] hover:text-[#202124] underline cursor-pointer"
                  >
                    Change email
                  </button>
                </div>
                <div>
                  <label
                    htmlFor="admin-password"
                    className="block text-xs font-semibold uppercase tracking-wide text-[#5f6368]"
                  >
                    Admin Password
                  </label>
                  <div className="relative mt-1.5">
                    <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5f6368]" />
                    <input
                      id="admin-password"
                      name="password"
                      type="password"
                      autoComplete="current-password"
                      autoFocus
                      required
                      value={password}
                      disabled={loading}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter admin password"
                      className="w-full rounded-xl border border-slate-300 bg-white py-3 pl-10 pr-4 text-sm text-[#202124] placeholder:text-slate-400 transition focus:border-[#1a73e8] focus:outline-none focus:ring-4 focus:ring-blue-100"
                    />
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-medium text-[#b3261e]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1a73e8] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1557b0] focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:opacity-60 cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {requiresPassword ? "Verifying..." : "Checking access..."}
                </>
              ) : (
                <>
                  {requiresPassword ? "Verify & Open Admin Dashboard" : "Login"}
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          <p className="mt-6 border-t border-slate-100 pt-4 text-center text-xs leading-relaxed text-[#5f6368]">
            Access is restricted to authorized Google Student Ambassadors listed in the official
            2026 program roster.
          </p>
        </div>
      </main>
    </div>
  );
}
