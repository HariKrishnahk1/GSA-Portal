"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Award,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileText,
  FolderUp,
  Globe,
  GraduationCap,
  Image as ImageIcon,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  Music,
  RefreshCw,
  ShieldCheck,
  Unlock,
} from "lucide-react";
import { GsaHeroBanner, GsaTopHeader } from "@/components/GsaBranding";
import { AmbassadorInfoPopup } from "@/components/AmbassadorInfoPopup";

export interface AmbassadorDashboardData {
  ambassador: {
    id: string;
    email: string;
    fullName: string;
    mobileNumber: string;
    collegeName: string;
    department: string;
    gid: string;
    supportEmail: string;
  };
  surveys: {
    preSurvey: {
      url: string;
      isUnlocked: boolean;
      status: "pending" | "completed";
      submittedAt: string | null;
    };
    submission: {
      isUnlocked: boolean;
      status: "pending" | "completed";
      geminiPlan2027Link: string;
      generatedImageDriveLink: string;
      googleDocsPublicLink: string;
      lyriaChatLink: string;
      lyriaMp3DriveLink: string;
      sheetSynced: boolean;
      sheetSyncError: string | null;
      submittedAt: string | null;
    };
    postSurvey: {
      url: string;
      isUnlocked: boolean;
      status: "pending" | "completed";
      submittedAt: string | null;
    };
  };
  certificate: {
    isUnlocked: boolean;
    certificateId: string | null;
    issuedAt: string | null;
  };
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

export function AmbassadorDashboardClient({
  initialData,
}: {
  initialData: AmbassadorDashboardData;
}) {
  const router = useRouter();
  const [data, setData] = useState<AmbassadorDashboardData>(initialData);
  const [refreshing, setRefreshing] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [downloadingCert, setDownloadingCert] = useState(false);
  const [certError, setCertError] = useState<string | null>(null);

  // Step 2 (2027 Plan Chat, Generated Image Drive, Public Google Docs, Lyria Chat, Public Drive MP3) form state
  const [geminiPlan2027Input, setGeminiPlan2027Input] = useState(
    initialData.surveys.submission.geminiPlan2027Link || ""
  );
  const [generatedImageDriveInput, setGeneratedImageDriveInput] = useState(
    initialData.surveys.submission.generatedImageDriveLink || ""
  );
  const [googleDocsInput, setGoogleDocsInput] = useState(
    initialData.surveys.submission.googleDocsPublicLink || ""
  );
  const [lyriaChatInput, setLyriaChatInput] = useState(
    initialData.surveys.submission.lyriaChatLink || ""
  );
  const [lyriaMp3DriveInput, setLyriaMp3DriveInput] = useState(
    initialData.surveys.submission.lyriaMp3DriveLink || ""
  );
  const [savingSubmission, setSavingSubmission] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [submissionMessage, setSubmissionMessage] = useState<string | null>(null);

  const refreshDashboard = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/ambassador/dashboard", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        router.push("/");
        return;
      }
      if (res.ok) {
        const json = (await res.json()) as AmbassadorDashboardData;
        setData(json);
        if (json.surveys.submission.geminiPlan2027Link) {
          setGeminiPlan2027Input((prev) => prev || json.surveys.submission.geminiPlan2027Link);
        }
        if (json.surveys.submission.generatedImageDriveLink) {
          setGeneratedImageDriveInput(
            (prev) => prev || json.surveys.submission.generatedImageDriveLink
          );
        }
        if (json.surveys.submission.googleDocsPublicLink) {
          setGoogleDocsInput((prev) => prev || json.surveys.submission.googleDocsPublicLink);
        }
        if (json.surveys.submission.lyriaChatLink) {
          setLyriaChatInput((prev) => prev || json.surveys.submission.lyriaChatLink);
        }
        if (json.surveys.submission.lyriaMp3DriveLink) {
          setLyriaMp3DriveInput((prev) => prev || json.surveys.submission.lyriaMp3DriveLink);
        }
      }
    } finally {
      setRefreshing(false);
    }
  }, [router]);

  useEffect(() => {
    const onFocus = () => {
      void refreshDashboard();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshDashboard]);

  const handleLogout = async () => {
    setLoggingOut(true);
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/");
    router.refresh();
  };

  const handleSubmitProjectLinks = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmissionError(null);
    setSubmissionMessage(null);
    setSavingSubmission(true);

    try {
      const res = await fetch("/api/ambassador/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          geminiPlan2027Link: geminiPlan2027Input.trim(),
          generatedImageDriveLink: generatedImageDriveInput.trim(),
          googleDocsPublicLink: googleDocsInput.trim(),
          lyriaChatLink: lyriaChatInput.trim(),
          lyriaMp3DriveLink: lyriaMp3DriveInput.trim(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        preCompleted?: boolean;
        error?: string;
        submission?: {
          sheetSynced?: boolean;
          sheetSyncError?: string | null;
        };
      };

      if (!res.ok || !json.ok) {
        setSubmissionError(
          json.error ||
            "Submission blocked. Verify every URL and ensure your Google Docs and Drive MP3 are set to Public."
        );
        return;
      }

      if (json.submission?.sheetSynced) {
        setSubmissionMessage(
          json.preCompleted
            ? "Public links verified, saved, and synced to Google Sheet! Post Survey is now unlocked."
            : "Public links verified, saved, and synced to Google Sheet! Complete Pre Survey to unlock Post Survey."
        );
      } else {
        setSubmissionMessage(
          json.preCompleted
            ? "Public links verified and saved! Post Survey is now unlocked."
            : "Public links verified and saved! Complete Pre Survey to unlock Post Survey."
        );
      }
      await refreshDashboard();
    } catch {
      setSubmissionError("Network error while verifying and saving your links.");
    } finally {
      setSavingSubmission(false);
    }
  };

  const handleDownloadCertificate = async () => {
    setCertError(null);
    setDownloadingCert(true);
    try {
      const res = await fetch("/api/certificate/download");
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setCertError(err.error || "Unable to download certificate right now.");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${data.certificate.certificateId || "GSA-2026-Certificate"}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      await refreshDashboard();
    } catch {
      setCertError("Network error while downloading certificate.");
    } finally {
      setDownloadingCert(false);
    }
  };

  const { ambassador, surveys, certificate } = data;
  const completedStepsCount =
    (surveys.preSurvey.status === "completed" ? 1 : 0) +
    (surveys.submission.status === "completed" ? 1 : 0) +
    (surveys.postSurvey.status === "completed" ? 1 : 0);

  return (
    <div className="min-h-screen flex flex-col pb-24">
      <GsaTopHeader
        subtitle="Ambassador Portal"
        rightBadgeText={`GID ${ambassador.gid}`}
        showLogout
        onLogout={handleLogout}
        loggingOut={loggingOut}
      />
      <GsaHeroBanner title="Google Student Ambassador 2026" compact />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        {/* Welcome & Profile Summary Card */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_6px_30px_rgba(15,23,42,0.05)] sm:p-7">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-[#1a73e8]">
                <ShieldCheck className="h-3.5 w-3.5" />
                Verified Google Student Ambassador
              </div>
              <h2 className="mt-2.5 text-2xl font-bold tracking-tight text-[#202124]">
                Welcome, {ambassador.fullName}
              </h2>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-[#5f6368]">
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="h-4 w-4 text-[#1a73e8]" />
                  {ambassador.email}
                </span>
                {ambassador.collegeName && (
                  <span className="inline-flex items-center gap-1.5">
                    <Building2 className="h-4 w-4 text-[#34a853]" />
                    {ambassador.collegeName}
                  </span>
                )}
                {ambassador.department && (
                  <span className="inline-flex items-center gap-1.5">
                    <GraduationCap className="h-4 w-4 text-[#fbbc04]" />
                    {ambassador.department}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[#5f6368]">
                  Ambassador GID
                </div>
                <div className="font-mono text-base font-bold text-[#202124]">
                  {ambassador.gid}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[#5f6368]">
                  Task Progress
                </div>
                <div className="text-base font-bold text-[#1a73e8]">
                  {completedStepsCount} / 3 Completed
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[#5f6368]">
                  Certificate Status
                </div>
                <div
                  className={`text-base font-bold ${
                    certificate.isUnlocked ? "text-[#34a853]" : "text-[#5f6368]"
                  }`}
                >
                  {certificate.isUnlocked ? "Unlocked" : "Locked"}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <p className="text-xs text-[#5f6368]">
              Complete Steps 1, 2, and 3 in order to automatically unlock your official certificate.
            </p>
            <button
              type="button"
              onClick={refreshDashboard}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#3c4043] transition hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              {refreshing ? "Refreshing..." : "Refresh Status"}
            </button>
          </div>
        </section>

        {/* Four Sequential Cards (2x2 Grid) */}
        <section className="mt-8 grid gap-6 md:grid-cols-2">
          {/* STEP 1 - PRE SURVEY */}
          <article className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] transition hover:-translate-y-0.5 hover:shadow-[0_12px_32px_rgba(26,115,232,0.1)]">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-[#1a73e8]">
                  Step 1
                </span>
                {surveys.preSurvey.status === "completed" ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-[#1e8e3e] border border-emerald-200">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Completed
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700 border border-amber-200">
                    <Clock className="h-3.5 w-3.5" />
                    Pending
                  </span>
                )}
              </div>

              <h3 className="mt-4 text-xl font-bold text-[#202124]">Pre Survey</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#5f6368]">
                Complete the Google Student Ambassador product trial survey.
              </p>

              {surveys.preSurvey.status === "completed" && surveys.preSurvey.submittedAt && (
                <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50/60 px-3.5 py-2.5 text-xs text-emerald-800">
                  <span className="font-semibold">Verified Submission:</span>
                  <div className="mt-0.5 font-medium">
                    {formatDateTime(surveys.preSurvey.submittedAt)}
                  </div>
                </div>
              )}
            </div>

            <div className="mt-6">
              <Link
                href="/survey/pre"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1a73e8] px-4 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1557b0]"
              >
                {surveys.preSurvey.status === "completed" ? "Open Pre Survey" : "Start Pre Survey"}
                <ExternalLink className="h-4 w-4" />
              </Link>
            </div>
          </article>

          {/* STEP 2 - 2027 PLAN, IMAGE CHAT, PUBLIC DOCS, LYRIA CHAT & PUBLIC DRIVE MP3 */}
          <article className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] transition hover:-translate-y-0.5 hover:shadow-[0_12px_32px_rgba(26,115,232,0.1)]">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-[#1a73e8]">
                  Step 2
                </span>
                {!surveys.submission.isUnlocked ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-[#5f6368] border border-slate-200">
                    <Lock className="h-3.5 w-3.5" />
                    Locked
                  </span>
                ) : surveys.submission.status === "completed" ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-[#1e8e3e] border border-emerald-200">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Verified &amp; Submitted
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700 border border-amber-200">
                    <Clock className="h-3.5 w-3.5" />
                    Pending
                  </span>
                )}
              </div>

              <div className="mt-4 flex items-center gap-2">
                <FolderUp
                  className={`h-5 w-5 ${
                    surveys.submission.isUnlocked ? "text-[#1a73e8]" : "text-slate-400"
                  }`}
                />
                <h3 className="text-xl font-bold text-[#202124]">
                  2027 Plan &amp; Lyria Public Links
                </h3>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[#5f6368]">
                Submit all 5 required links below. Your generated image (Google Drive), Google Docs
                file, and Google Drive Lyria <code>.mp3</code> audio must all be set to{" "}
                <strong>Public (&ldquo;Anyone with the link&rdquo;)</strong> to pass verification
                and move on.
              </p>

              {!surveys.submission.isUnlocked ? (
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-[#5f6368]">
                  Complete and submit the <strong>Pre Survey (Step 1)</strong> first to unlock this
                  upload section.
                </div>
              ) : (
                <form onSubmit={handleSubmitProjectLinks} className="mt-4 space-y-3">
                  <div>
                    <label
                      htmlFor="gemini-2027-plan-link"
                      className="block text-[11px] font-semibold uppercase tracking-wide text-[#5f6368]"
                    >
                      1. Gemini Chat Link (2027 Plan)
                    </label>
                    <p className="mt-0.5 text-[11px] text-[#5f6368]">
                      Share the link to your Gemini chat where you planned your 2027.
                    </p>
                    <div className="relative mt-1">
                      <MessageSquare className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5f6368]" />
                      <input
                        id="gemini-2027-plan-link"
                        type="url"
                        required
                        value={geminiPlan2027Input}
                        onChange={(e) => setGeminiPlan2027Input(e.target.value)}
                        placeholder="https://share.gemini.google/..."
                        className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-[#202124] placeholder:text-slate-400 focus:border-[#1a73e8] focus:outline-none focus:ring-2 focus:ring-blue-100"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="generated-image-drive-link"
                      className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[#5f6368]"
                    >
                      <span>2. Generated Image Google Drive Link</span>
                      <span className="inline-flex items-center gap-1 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-[#1a73e8]">
                        <Globe className="h-2.5 w-2.5" />
                        Public Image
                      </span>
                    </label>
                    <p className="mt-0.5 text-[11px] text-[#5f6368]">
                      Upload your generated image to Google Drive with General access set to &ldquo;Anyone with the link&rdquo;, and paste the file link here.
                    </p>
                    <div className="relative mt-1">
                      <ImageIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5f6368]" />
                      <input
                        id="generated-image-drive-link"
                        type="url"
                        required
                        value={generatedImageDriveInput}
                        onChange={(e) => setGeneratedImageDriveInput(e.target.value)}
                        placeholder="https://drive.google.com/file/d/.../view?usp=sharing"
                        className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-[#202124] placeholder:text-slate-400 focus:border-[#1a73e8] focus:outline-none focus:ring-2 focus:ring-blue-100"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="google-docs-public-link"
                      className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[#5f6368]"
                    >
                      <span>3. AI-Generated Google Docs Link</span>
                      <span className="inline-flex items-center gap-1 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-[#1a73e8]">
                        <Globe className="h-2.5 w-2.5" />
                        Public Only
                      </span>
                    </label>
                    <p className="mt-0.5 text-[11px] text-[#5f6368]">
                      Google Docs created from your chat. Must be shared publicly (not Private/Restricted).
                    </p>
                    <div className="relative mt-1">
                      <FileText className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5f6368]" />
                      <input
                        id="google-docs-public-link"
                        type="url"
                        required
                        value={googleDocsInput}
                        onChange={(e) => setGoogleDocsInput(e.target.value)}
                        placeholder="https://docs.google.com/document/d/.../edit?usp=sharing"
                        className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-[#202124] placeholder:text-slate-400 focus:border-[#1a73e8] focus:outline-none focus:ring-2 focus:ring-blue-100"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="lyria-chat-link"
                      className="block text-[11px] font-semibold uppercase tracking-wide text-[#5f6368]"
                    >
                      4. Lyria Chat Conversation Link
                    </label>
                    <p className="mt-0.5 text-[11px] text-[#5f6368]">
                      Link to the Lyria conversation where you generated your audio track.
                    </p>
                    <div className="relative mt-1">
                      <MessageSquare className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5f6368]" />
                      <input
                        id="lyria-chat-link"
                        type="url"
                        required
                        value={lyriaChatInput}
                        onChange={(e) => setLyriaChatInput(e.target.value)}
                        placeholder="https://share.gemini.google/... or https://labs.google/..."
                        className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-[#202124] placeholder:text-slate-400 focus:border-[#1a73e8] focus:outline-none focus:ring-2 focus:ring-blue-100"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="lyria-mp3-drive-link"
                      className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[#5f6368]"
                    >
                      <span>5. Lyria Audio (.mp3) Google Drive Link</span>
                      <span className="inline-flex items-center gap-1 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-[#1a73e8]">
                        <Globe className="h-2.5 w-2.5" />
                        Public .mp3
                      </span>
                    </label>
                    <p className="mt-0.5 text-[11px] text-[#5f6368]">
                      Upload the <code>.mp3</code> file in Google Drive with General access set to &ldquo;Anyone with the link&rdquo;.
                    </p>
                    <div className="relative mt-1">
                      <Music className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5f6368]" />
                      <input
                        id="lyria-mp3-drive-link"
                        type="url"
                        required
                        value={lyriaMp3DriveInput}
                        onChange={(e) => setLyriaMp3DriveInput(e.target.value)}
                        placeholder="https://drive.google.com/file/d/.../view?usp=sharing"
                        className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs text-[#202124] placeholder:text-slate-400 focus:border-[#1a73e8] focus:outline-none focus:ring-2 focus:ring-blue-100"
                      />
                    </div>
                  </div>

                  {submissionError && (
                    <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#b3261e]">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{submissionError}</span>
                    </div>
                  )}

                  {submissionMessage && (
                    <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#34a853]" />
                      <span>{submissionMessage}</span>
                    </div>
                  )}

                  {surveys.submission.status === "completed" && surveys.submission.submittedAt && (
                    <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 px-3 py-2 text-[11px] text-emerald-900">
                      <strong>Verified &amp; Saved:</strong> {formatDateTime(surveys.submission.submittedAt)}
                      {" • "}
                      <span className="font-semibold text-[#1e8e3e]">
                        {surveys.submission.sheetSynced
                          ? "Synced to Google Sheet"
                          : "Recorded in Portal"}
                      </span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingSubmission}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1a73e8] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1557b0] disabled:opacity-60 cursor-pointer"
                  >
                    {savingSubmission ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Verifying Public Access &amp; Saving...
                      </>
                    ) : surveys.submission.status === "completed" ? (
                      "Verify & Update Links"
                    ) : (
                      "Verify & Submit Public Links"
                    )}
                  </button>
                </form>
              )}
            </div>

            {!surveys.submission.isUnlocked && (
              <div className="mt-6">
                <button
                  type="button"
                  disabled
                  className="flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-100 px-4 py-3 text-sm font-semibold text-slate-400"
                >
                  <Lock className="h-4 w-4" />
                  Complete Pre Survey First
                </button>
              </div>
            )}
          </article>

          {/* STEP 3 - POST SURVEY */}
          <article className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] transition hover:-translate-y-0.5 hover:shadow-[0_12px_32px_rgba(26,115,232,0.1)]">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-[#1a73e8]">
                  Step 3
                </span>
                {!surveys.postSurvey.isUnlocked ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-[#5f6368] border border-slate-200">
                    <Lock className="h-3.5 w-3.5" />
                    Locked
                  </span>
                ) : surveys.postSurvey.status === "completed" ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-[#1e8e3e] border border-emerald-200">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Completed
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700 border border-amber-200">
                    <Clock className="h-3.5 w-3.5" />
                    Pending
                  </span>
                )}
              </div>

              <h3 className="mt-4 text-xl font-bold text-[#202124]">Post Survey</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#5f6368]">
                Share your feedback about the Google Student Ambassador product trial.
              </p>

              {!surveys.postSurvey.isUnlocked && (
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-[#5f6368]">
                  {surveys.preSurvey.status !== "completed"
                    ? "Complete and submit the Pre Survey (Step 1) first."
                      : surveys.submission.status !== "completed"
                        ? "Submit all 5 verified public links in Step 2 (2027 Plan Chat, Generated Image Drive Link, Public Google Docs, Lyria Chat, and Public Drive MP3) to unlock the Post Survey."
                        : "Locked by administrator. This survey will open once the feedback window is unlocked."}
                </div>
              )}

              {surveys.postSurvey.status === "completed" && surveys.postSurvey.submittedAt && (
                <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50/60 px-3.5 py-2.5 text-xs text-emerald-800">
                  <span className="font-semibold">Verified Submission:</span>
                  <div className="mt-0.5 font-medium">
                    {formatDateTime(surveys.postSurvey.submittedAt)}
                  </div>
                </div>
              )}
            </div>

            <div className="mt-6">
              {surveys.postSurvey.isUnlocked ? (
                <Link
                  href="/survey/post"
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1a73e8] px-4 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1557b0]"
                >
                  {surveys.postSurvey.status === "completed"
                    ? "Open Post Survey"
                    : "Start Post Survey"}
                  <ExternalLink className="h-4 w-4" />
                </Link>
              ) : (
                <button
                  type="button"
                  disabled
                  className="flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-100 px-4 py-3 text-sm font-semibold text-slate-400"
                >
                  <Lock className="h-4 w-4" />
                  {surveys.preSurvey.status !== "completed"
                    ? "Complete Pre Survey First"
                    : surveys.submission.status !== "completed"
                      ? "Submit Drive & Gemini Links First"
                      : "Locked by Admin"}
                </button>
              )}
            </div>
          </article>

          {/* STEP 4 - CERTIFICATE */}
          <article className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] transition hover:-translate-y-0.5 hover:shadow-[0_12px_32px_rgba(52,168,83,0.12)]">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-[#1e8e3e]">
                  Step 4
                </span>
                {certificate.isUnlocked ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-[#1e8e3e] border border-emerald-200">
                    <Unlock className="h-3.5 w-3.5" />
                    Unlocked
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-[#5f6368] border border-slate-200">
                    <Lock className="h-3.5 w-3.5" />
                    Locked
                  </span>
                )}
              </div>

              <div className="mt-4 flex items-center gap-2.5">
                <Award
                  className={`h-6 w-6 ${
                    certificate.isUnlocked ? "text-[#34a853]" : "text-slate-400"
                  }`}
                />
                <h3 className="text-xl font-bold text-[#202124]">Certificate</h3>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-[#5f6368]">
                Download your Google Student Ambassador participation certificate.
              </p>

              {!certificate.isUnlocked ? (
                <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-[#5f6368]">
                  Automatically unlocks once <strong>Pre Survey</strong>,{" "}
                  <strong>Drive &amp; Gemini Links</strong>, and <strong>Post Survey</strong> are
                  all completed.
                </div>
              ) : (
                <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900">
                  <div className="font-semibold">Eligible for Official Certificate</div>
                  {certificate.certificateId && (
                    <div className="mt-0.5 font-mono text-[11px]">
                      ID: {certificate.certificateId}
                    </div>
                  )}
                </div>
              )}

              {certError && (
                <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#b3261e]">
                  {certError}
                </div>
              )}
            </div>

            <div className="mt-6">
              {certificate.isUnlocked ? (
                <button
                  type="button"
                  onClick={handleDownloadCertificate}
                  disabled={downloadingCert}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#34a853] px-4 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1e8e3e] disabled:opacity-60 cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  {downloadingCert ? "Preparing PDF..." : "Download Certificate"}
                </button>
              ) : (
                <button
                  type="button"
                  disabled
                  className="flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-100 px-4 py-3 text-sm font-semibold text-slate-400"
                >
                  <Lock className="h-4 w-4" />
                  Complete Steps 1–3 to Unlock
                </button>
              )}
            </div>
          </article>
        </section>
      </main>

      <AmbassadorInfoPopup
        gid={ambassador.gid}
        ambassadorEmail={ambassador.supportEmail}
      />
    </div>
  );
}
