"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, ExternalLink, ShieldCheck } from "lucide-react";
import { GsaLogo } from "@/components/GsaBranding";
import { AmbassadorInfoPopup } from "@/components/AmbassadorInfoPopup";

interface EmbeddedSurveyClientProps {
  surveyType: "pre" | "post";
  surveyUrl: string;
  gid: string;
  supportEmail: string;
  ambassadorEmail: string;
}

interface TallyMessage {
  event?: string;
  payload?: {
    id?: string;
    submissionId?: string;
    respondentId?: string;
    formId?: string;
    createdAt?: string;
  };
}

export function EmbeddedSurveyClient({
  surveyType,
  surveyUrl,
  gid,
  supportEmail,
  ambassadorEmail,
}: EmbeddedSurveyClientProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const recordedRef = useRef(false);
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [submitStatus, setSubmitStatus] = useState<"idle" | "saving" | "completed" | "error">(
    "idle"
  );
  const [submitError, setSubmitError] = useState<string | null>(null);

  const expectedSurveyOrigin = useMemo(() => {
    try {
      return new URL(surveyUrl).origin;
    } catch {
      return "";
    }
  }, [surveyUrl]);

  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      // Only accept messages coming directly from our survey iframe
      if (!iframeRef.current?.contentWindow || event.source !== iframeRef.current.contentWindow) {
        return;
      }

      const originAllowed =
        event.origin === expectedSurveyOrigin ||
        event.origin === "https://tally.so" ||
        event.origin.endsWith(".tally.so");

      if (!originAllowed) {
        return;
      }

      let parsed: TallyMessage | null = null;
      if (typeof event.data === "string") {
        try {
          parsed = JSON.parse(event.data) as TallyMessage;
        } catch {
          return;
        }
      } else if (event.data && typeof event.data === "object") {
        parsed = event.data as TallyMessage;
      }

      if (!parsed || parsed.event !== "Tally.FormSubmitted" || recordedRef.current) {
        return;
      }

      recordedRef.current = true;
      setSubmitStatus("saving");
      setSubmitError(null);

      const submissionId =
        parsed.payload?.id ||
        parsed.payload?.submissionId ||
        parsed.payload?.respondentId ||
        `embed_${Date.now()}`;

      try {
        const res = await fetch("/api/ambassador/survey-submitted", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            surveyType: surveyType === "post" ? "post_survey" : "pre_survey",
            submissionId,
            formId: parsed.payload?.formId,
            submittedAt: parsed.payload?.createdAt || new Date().toISOString(),
            origin: event.origin,
          }),
        });

        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          recordedRef.current = false;
          setSubmitStatus("error");
          setSubmitError(errJson.error || "Could not update portal completion status.");
          return;
        }

        setSubmitStatus("completed");
      } catch {
        recordedRef.current = false;
        setSubmitStatus("error");
        setSubmitError("Network error while recording survey completion.");
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [expectedSurveyOrigin, surveyType]);

  const title =
    surveyType === "post"
      ? "Post Survey – Product Trial Participant's Feedback"
      : "Pre Survey – Product Trial";

  return (
    <div className="flex h-screen flex-col bg-[#f8f9fa]">
      {/* Compact Portal Control Bar */}
      <header className="shrink-0 bg-white shadow-xs">
        <div className="mx-auto flex h-13 max-w-full items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#202124] transition hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Dashboard
            </Link>
            <div className="hidden items-center gap-2 sm:flex min-w-0">
              <GsaLogo className="h-6 w-6 shrink-0" />
              <span className="truncate text-sm font-semibold text-[#202124]">{title}</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {submitStatus === "completed" ? (
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-[#1e8e3e] hover:bg-emerald-100"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Completed! View Dashboard
              </Link>
            ) : (
              <span className="hidden items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-[11px] font-medium text-[#1a73e8] md:inline-flex">
                <ShieldCheck className="h-3.5 w-3.5" />
                Signed in: {ambassadorEmail}
              </span>
            )}
            <a
              href={surveyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1a73e8] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#1557b0]"
            >
              Open in New Tab
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
        <div className="gsa-multicolor-line" />
      </header>

      {/* Live Completion Banner after Tally Form Submit */}
      {submitStatus === "completed" && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="h-4 w-4 text-[#34a853]" />
            <span>
              Your {surveyType === "post" ? "Post Survey" : "Pre Survey"} submission was detected
              and marked as Completed!
            </span>
          </div>
          <Link
            href="/dashboard"
            className="rounded-lg bg-[#34a853] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1e8e3e]"
          >
            Return to Dashboard
          </Link>
        </div>
      )}

      {submitStatus === "error" && submitError && (
        <div className="border-b border-red-200 bg-red-50 px-4 py-2 text-xs font-medium text-[#b3261e]">
          {submitError}
        </div>
      )}

      {/* Embedded Live Survey Form */}
      <div className="relative flex-1 overflow-hidden">
        {!iframeLoaded && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#f8f9fa] text-sm font-medium text-[#5f6368]">
            Loading official Google Student Ambassador survey...
          </div>
        )}
        <iframe
          ref={iframeRef}
          src={surveyUrl}
          title={title}
          onLoad={() => setIframeLoaded(true)}
          className="h-full w-full border-0 bg-white"
          allow="clipboard-write"
        />
      </div>

      {/* Floating Ambassador Info Popup directly on the survey page */}
      <AmbassadorInfoPopup gid={gid} ambassadorEmail={supportEmail} />
    </div>
  );
}
