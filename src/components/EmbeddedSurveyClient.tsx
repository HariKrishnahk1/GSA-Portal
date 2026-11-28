"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ExternalLink, ShieldCheck } from "lucide-react";
import { GsaLogo } from "@/components/GsaBranding";
import { AmbassadorInfoPopup } from "@/components/AmbassadorInfoPopup";

interface EmbeddedSurveyClientProps {
  surveyType: "pre" | "post";
  surveyUrl: string;
  gid: string;
  supportEmail: string;
  ambassadorEmail: string;
}

export function EmbeddedSurveyClient({
  surveyType,
  surveyUrl,
  gid,
  supportEmail,
  ambassadorEmail,
}: EmbeddedSurveyClientProps) {
  const [iframeLoaded, setIframeLoaded] = useState(false);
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
            <span className="hidden items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-[11px] font-medium text-[#1a73e8] md:inline-flex">
              <ShieldCheck className="h-3.5 w-3.5" />
              Signed in: {ambassadorEmail}
            </span>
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

      {/* Embedded Live Survey Form */}
      <div className="relative flex-1 overflow-hidden">
        {!iframeLoaded && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#f8f9fa] text-sm font-medium text-[#5f6368]">
            Loading official Google Student Ambassador survey...
          </div>
        )}
        <iframe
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
