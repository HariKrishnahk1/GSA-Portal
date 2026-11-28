import Link from "next/link";
import { ArrowLeft, Check, ShieldCheck } from "lucide-react";
import { GsaHeroBanner, GsaTopHeader } from "@/components/GsaBranding";
import { AmbassadorInfoPopup } from "@/components/AmbassadorInfoPopup";
import { getPublicPortalMeta } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function SurveyConfirmationPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>;
}) {
  const params = await searchParams;
  const isPost = params.type === "post";
  const subtitle = isPost ? "Product trial participant's feedback" : "Product trial";
  const portalMeta = getPublicPortalMeta();

  return (
    <div className="min-h-screen flex flex-col pb-24">
      <GsaTopHeader
        subtitle={subtitle}
        rightBadgeText={isPost ? "TASK SUBMISSION" : "Task Submission"}
      />
      <GsaHeroBanner title="Google Student Ambassador 2026" />

      <main className="mx-auto flex w-full max-w-3xl flex-1 justify-center px-4 py-8 sm:py-12">
        <div className="w-full rounded-2xl border border-slate-200/80 bg-white px-6 py-16 text-center shadow-[0_8px_36px_rgba(15,23,42,0.06)] sm:px-12 sm:py-24">
          {/* Blue circular checkmark matching the official confirmation screenshots */}
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#e8f0fe]">
            <Check className="h-6 w-6 stroke-[2.6] text-[#1a73e8]" />
          </div>

          <h2 className="mt-6 text-xl font-bold tracking-tight text-[#202124] sm:text-2xl">
            Thanks for completing this form!
          </h2>

          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[#5f6368]">
            Your {isPost ? "Product Trial Feedback (Post Survey)" : "Product Trial (Pre Survey)"}{" "}
            response has been submitted.
          </p>

          <div className="mx-auto mt-6 flex max-w-md items-start gap-2.5 rounded-xl border border-blue-100 bg-blue-50/70 px-4 py-3 text-left text-xs text-[#3c4043]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#1a73e8]" />
            <span>
              Attendance is automatically verified from the official Google Forms response sheet.
              Return to your dashboard to view your updated status.
            </span>
          </div>

          <div className="mt-8">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-xl bg-[#1a73e8] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#1557b0]"
            >
              <ArrowLeft className="h-4 w-4" />
              Return to Ambassador Dashboard
            </Link>
          </div>
        </div>
      </main>

      <AmbassadorInfoPopup
        gid={portalMeta.ambassadorGid}
        ambassadorEmail={portalMeta.ambassadorSupportEmail}
      />
    </div>
  );
}
