"use client";

import React, { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileSpreadsheet,
  LayoutDashboard,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Unlock,
  Upload,
  Users,
} from "lucide-react";
import { GsaTopHeader } from "@/components/GsaBranding";
import type {
  AuditLogRecord,
  CertificateConfig,
  CertificateTextPlacement,
  ExcelSyncStats,
} from "@/types";

interface AdminAmbassadorRow {
  id: string;
  email: string;
  fullName: string;
  mobileNumber: string;
  collegeName: string;
  department: string;
  lastSyncedAt: string;
  preSurveyStatus: "completed" | "pending";
  preSubmittedAt: string | null;
  preResponseId: string | null;
  geminiPlan2027Link: string | null;
  generatedImageDriveLink: string | null;
  googleDocsPublicLink: string | null;
  lyriaChatLink: string | null;
  lyriaMp3DriveLink: string | null;
  sheetSynced: boolean;
  sheetSyncError: string | null;
  postSurveyStatus: "completed" | "pending";
  postSubmittedAt: string | null;
  postResponseId: string | null;
  certificateEligible: boolean;
  certificateId: string | null;
  certificateIssuedAt: string | null;
}

export interface AdminOverviewPayload {
  overview: {
    totalEligibleAmbassadors: number;
    totalPreCompletions: number;
    totalPostCompletions: number;
    totalCompletedAmbassadors: number;
    totalCertificatesGenerated: number;
    lastExcelSyncAt: string | null;
  };
  ambassadors: AdminAmbassadorRow[];
  filters: {
    colleges: string[];
    departments: string[];
  };
  excel: {
    hasUrlConfigured: boolean;
    configuredUrl: string;
    stats: ExcelSyncStats;
  };
  surveySettings: {
    preSurvey: { surveyUrl: string; isUnlocked: boolean; updatedAt: string };
    postSurvey: { surveyUrl: string; isUnlocked: boolean; updatedAt: string };
  };
  submissionsSheet: {
    sheetId: string;
    writeConfigured: boolean;
    totalSubmissions: number;
    pendingSheetSync: number;
  };
  certificateConfig: CertificateConfig;
  auditLogs: AuditLogRecord[];
}

type AdminTab = "overview" | "ambassadors" | "excel" | "surveys" | "certificates";

function formatTs(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

export function AdminDashboardClient({
  initialData,
  adminEmail,
}: {
  initialData: AdminOverviewPayload;
  adminEmail: string;
}) {
  const router = useRouter();
  const [data, setData] = useState<AdminOverviewPayload>(initialData);
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [loggingOut, setLoggingOut] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Ambassador filters & table pagination (keeps 3,000+ rows snappy)
  const [searchQuery, setSearchQuery] = useState("");
  const [collegeFilter, setCollegeFilter] = useState("all");
  const [deptFilter, setDeptFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [ambPage, setAmbPage] = useState(1);
  const [attPage, setAttPage] = useState(1);
  const PAGE_SIZE = 100;

  // Excel management state
  const [excelUrlInput, setExcelUrlInput] = useState(initialData.excel.configuredUrl || "");
  const [savingExcelUrl, setSavingExcelUrl] = useState(false);
  const [syncingExcel, setSyncingExcel] = useState(false);

  // Survey management state
  const [preUrlInput, setPreUrlInput] = useState(initialData.surveySettings.preSurvey.surveyUrl);
  const [postUrlInput, setPostUrlInput] = useState(initialData.surveySettings.postSurvey.surveyUrl);
  const [savingSurvey, setSavingSurvey] = useState(false);

  // Certificate management state
  const [certConfig, setCertConfig] = useState<CertificateConfig>(initialData.certificateConfig);
  const [uploadingTemplate, setUploadingTemplate] = useState(false);
  const [savingPlacement, setSavingPlacement] = useState(false);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [templatePreviewBuster, setTemplatePreviewBuster] = useState(Date.now());

  // Google Sheet link writer config state
  const [sheetWebhookUrl, setSheetWebhookUrl] = useState("");
  const [sheetWriteSecret, setSheetWriteSecret] = useState("");
  const [savingSheetWriter, setSavingSheetWriter] = useState(false);

  const reloadOverview = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        router.push("/");
        return;
      }
      if (res.ok) {
        const json = (await res.json()) as AdminOverviewPayload;
        setData(json);
        setExcelUrlInput(json.excel.configuredUrl || "");
        setPreUrlInput(json.surveySettings.preSurvey.surveyUrl);
        setPostUrlInput(json.surveySettings.postSurvey.surveyUrl);
        setCertConfig(json.certificateConfig);
      }
    } finally {
      setRefreshing(false);
    }
  }, [router]);

  const handleLogout = async () => {
    setLoggingOut(true);
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/");
    router.refresh();
  };

  const handleResetAll = async () => {
    if (
      !window.confirm(
        "Reset all logs, survey completions, Step 2 public link submissions, and issued certificates to start fresh from Step 1?\n\n(Your ambassador roster, survey URLs, and uploaded certificate template will be preserved.)"
      )
    ) {
      return;
    }

    setBanner(null);
    setResetting(true);
    try {
      const res = await fetch("/api/admin/reset", { method: "POST" });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        deleted?: {
          auditLogs: number;
          surveyCompletions: number;
          submissions: number;
          certificates: number;
        };
      };
      if (!res.ok || !json.ok) {
        setBanner({ type: "error", text: json.error || "Failed to reset portal logs and progress." });
        return;
      }

      setBanner({
        type: "success",
        text: `Portal reset complete: cleared ${json.deleted?.auditLogs || 0} logs, ${json.deleted?.surveyCompletions || 0} survey completions, ${json.deleted?.submissions || 0} link submissions, and ${json.deleted?.certificates || 0} certificates. Ready to start fresh!`,
      });
      await reloadOverview();
    } finally {
      setResetting(false);
    }
  };

  const filteredAmbassadors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return data.ambassadors.filter((a) => {
      if (q && !a.fullName.toLowerCase().includes(q) && !a.email.toLowerCase().includes(q)) {
        return false;
      }
      if (collegeFilter !== "all" && a.collegeName !== collegeFilter) {
        return false;
      }
      if (deptFilter !== "all" && a.department !== deptFilter) {
        return false;
      }
      if (statusFilter === "both_completed") {
        return a.preSurveyStatus === "completed" && a.postSurveyStatus === "completed";
      }
      if (statusFilter === "pre_only") {
        return a.preSurveyStatus === "completed" && a.postSurveyStatus === "pending";
      }
      if (statusFilter === "post_only") {
        return a.preSurveyStatus === "pending" && a.postSurveyStatus === "completed";
      }
      if (statusFilter === "pending") {
        return a.preSurveyStatus === "pending" && a.postSurveyStatus === "pending";
      }
      return true;
    });
  }, [data.ambassadors, searchQuery, collegeFilter, deptFilter, statusFilter]);

  const handleSaveExcelUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setSavingExcelUrl(true);
    try {
      const res = await fetch("/api/admin/excel", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: excelUrlInput }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "Failed to update Excel URL." });
      } else {
        setBanner({
          type: "success",
          text: "Excel source URL updated. Click Sync Excel to import records.",
        });
        await reloadOverview();
      }
    } finally {
      setSavingExcelUrl(false);
    }
  };

  const handleSyncExcel = async () => {
    setBanner(null);
    setSyncingExcel(true);
    try {
      const res = await fetch("/api/admin/excel", { method: "POST" });
      const json = (await res.json()) as { error?: string; stats?: ExcelSyncStats };
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "Excel synchronization failed." });
      } else {
        setBanner({
          type: "success",
          text: `Excel synchronized: ${json.stats?.importedCount || 0} eligible ambassadors loaded.`,
        });
      }
      await reloadOverview();
    } finally {
      setSyncingExcel(false);
    }
  };

  const handleTogglePostSurvey = async () => {
    setBanner(null);
    setSavingSurvey(true);
    try {
      const nextState = !data.surveySettings.postSurvey.isUnlocked;
      const res = await fetch("/api/admin/surveys", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ surveyType: "post_survey", isUnlocked: nextState }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "Failed to update Post Survey state." });
      } else {
        setBanner({
          type: "success",
          text: nextState
            ? "Post Survey is now UNLOCKED for all ambassadors."
            : "Post Survey is now LOCKED.",
        });
        await reloadOverview();
      }
    } finally {
      setSavingSurvey(false);
    }
  };

  const handleSaveSurveyUrls = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);

    const nextPre = preUrlInput.trim();
    const nextPost = postUrlInput.trim();
    const preChanged = nextPre !== data.surveySettings.preSurvey.surveyUrl.trim();
    const postChanged = nextPost !== data.surveySettings.postSurvey.surveyUrl.trim();

    if (!preChanged && !postChanged) {
      setBanner({ type: "success", text: "Survey URLs are already up to date." });
      return;
    }

    const changedLabels = [
      preChanged ? "Pre Survey" : null,
      postChanged ? "Post Survey" : null,
    ]
      .filter(Boolean)
      .join(" & ");

    if (
      !window.confirm(
        `Updating the ${changedLabels} link will automatically reset all completion statuses for the changed survey to Pending and re-lock certificates until re-completed. Continue?`
      )
    ) {
      return;
    }

    setSavingSurvey(true);
    try {
      const requests: Array<Promise<Response>> = [];
      if (preChanged) {
        requests.push(
          fetch("/api/admin/surveys", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ surveyType: "pre_survey", surveyUrl: nextPre }),
          })
        );
      }
      if (postChanged) {
        requests.push(
          fetch("/api/admin/surveys", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ surveyType: "post_survey", surveyUrl: nextPost }),
          })
        );
      }

      const responses = await Promise.all(requests);
      const payloads = (await Promise.all(responses.map((r) => r.json().catch(() => ({}))))) as Array<{
        error?: string;
        resetCompletionsCount?: number;
      }>;

      if (responses.some((r) => !r.ok)) {
        const firstErr = payloads.find((p) => p.error)?.error;
        setBanner({
          type: "error",
          text: firstErr || "Failed to update survey URLs. Check URL format.",
        });
      } else {
        const totalReset = payloads.reduce((sum, p) => sum + (p.resetCompletionsCount || 0), 0);
        setBanner({
          type: "success",
          text: `${changedLabels} URL updated. Reset ${totalReset} previous completion record(s) to Pending.`,
        });
        await reloadOverview();
      }
    } finally {
      setSavingSurvey(false);
    }
  };

  const handleUploadTemplate = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBanner(null);
    setUploadingTemplate(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/admin/certificates", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as { error?: string; config?: CertificateConfig };
      if (!res.ok || !json.config) {
        setBanner({ type: "error", text: json.error || "Template upload failed." });
      } else {
        setCertConfig(json.config);
        setTemplatePreviewBuster(Date.now());
        setBanner({ type: "success", text: `Uploaded template "${file.name}".` });
        await reloadOverview();
      }
    } finally {
      setUploadingTemplate(false);
      e.target.value = "";
    }
  };

  const handleSavePlacement = async () => {
    setBanner(null);
    setSavingPlacement(true);
    try {
      const res = await fetch("/api/admin/certificates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: certConfig.name,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "Failed to save placement settings." });
      } else {
        setBanner({ type: "success", text: "Certificate text placement saved." });
        await reloadOverview();
      }
    } finally {
      setSavingPlacement(false);
    }
  };

  const handleRegenerateCertificate = async (ambassadorId: string) => {
    setBanner(null);
    setRegeneratingId(ambassadorId);
    try {
      const res = await fetch("/api/admin/certificates", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ambassadorId }),
      });
      const json = (await res.json()) as { error?: string; certificate?: { certificate_id: string } };
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "Regeneration failed." });
      } else {
        setBanner({
          type: "success",
          text: `Certificate ${json.certificate?.certificate_id || ""} regenerated.`,
        });
        await reloadOverview();
      }
    } finally {
      setRegeneratingId(null);
    }
  };

  const updatePlacementField = (
    field: "name" | "certificateId" | "issueDate",
    patch: Partial<CertificateTextPlacement>
  ) => {
    setCertConfig((prev) => ({
      ...prev,
      [field]: { ...prev[field], ...patch },
    }));
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: "overview", label: "Overview", icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: "ambassadors", label: "Ambassadors", icon: <Users className="h-4 w-4" /> },
    { id: "excel", label: "Excel Sync", icon: <FileSpreadsheet className="h-4 w-4" /> },
    { id: "surveys", label: "Surveys", icon: <ClipboardCheck className="h-4 w-4" /> },
    { id: "certificates", label: "Certificates", icon: <Award className="h-4 w-4" /> },
  ];

  const completedAmbassadorsList = data.ambassadors.filter((a) => a.certificateEligible);

  return (
    <div className="min-h-screen flex flex-col">
      <GsaTopHeader
        subtitle="Admin Console"
        rightBadgeText={adminEmail}
        showLogout
        isAdmin
        onLogout={handleLogout}
        loggingOut={loggingOut}
      />

      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row">
        {/* Sidebar Navigation */}
        <aside className="w-full shrink-0 lg:w-60">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-3 shadow-xs">
            <div className="px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-[#5f6368]">
              Administration
            </div>
            <nav className="mt-1 flex gap-1 overflow-x-auto lg:flex-col">
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition cursor-pointer ${
                      active
                        ? "bg-blue-50 text-[#1a73e8]"
                        : "text-[#5f6368] hover:bg-slate-50 hover:text-[#202124]"
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="mt-4 border-t border-slate-100 pt-3 px-1 space-y-2">
              <button
                type="button"
                onClick={reloadOverview}
                disabled={refreshing || resetting}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-[#3c4043] hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                {refreshing ? "Refreshing..." : "Refresh Data"}
              </button>
              <button
                type="button"
                onClick={handleResetAll}
                disabled={resetting || refreshing}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-[#b3261e] hover:bg-red-100 disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className={`h-3.5 w-3.5 ${resetting ? "animate-spin" : ""}`} />
                {resetting ? "Resetting..." : "Reset & Start Fresh"}
              </button>
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <main className="min-w-0 flex-1 space-y-6">
          {banner && (
            <div
              role="status"
              className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium ${
                banner.type === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : "border-red-200 bg-red-50 text-[#b3261e]"
              }`}
            >
              {banner.type === "success" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#34a853]" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>{banner.text}</span>
            </div>
          )}

          {/* TAB 1: OVERVIEW */}
          {activeTab === "overview" && (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {[
                  {
                    label: "Eligible Ambassadors",
                    value: data.overview.totalEligibleAmbassadors,
                    accent: "text-[#1a73e8]",
                    bg: "bg-blue-50",
                  },
                  {
                    label: "Pre Survey Completions",
                    value: data.overview.totalPreCompletions,
                    accent: "text-[#1e8e3e]",
                    bg: "bg-emerald-50",
                  },
                  {
                    label: "Post Survey Completions",
                    value: data.overview.totalPostCompletions,
                    accent: "text-[#1e8e3e]",
                    bg: "bg-emerald-50",
                  },
                  {
                    label: "Both Surveys Completed",
                    value: data.overview.totalCompletedAmbassadors,
                    accent: "text-[#1a73e8]",
                    bg: "bg-blue-50",
                  },
                  {
                    label: "Certificates Generated",
                    value: data.overview.totalCertificatesGenerated,
                    accent: "text-amber-700",
                    bg: "bg-amber-50",
                  },
                  {
                    label: "Last Excel Sync",
                    value: formatTs(data.overview.lastExcelSyncAt),
                    accent: "text-[#202124]",
                    bg: "bg-slate-100",
                    isText: true,
                  },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs"
                  >
                    <div className="text-xs font-semibold uppercase tracking-wide text-[#5f6368]">
                      {stat.label}
                    </div>
                    <div
                      className={`mt-2 font-bold ${
                        stat.isText ? "text-base" : "text-3xl"
                      } ${stat.accent}`}
                    >
                      {stat.value}
                    </div>
                  </div>
                ))}
              </div>

              {/* Recent Audit Logs */}
              <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-[#202124]">
                    Recent Security & Audit Logs
                  </h3>
                  <button
                    type="button"
                    onClick={handleResetAll}
                    disabled={resetting}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-[#b3261e] hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                  >
                    <RotateCcw className={`h-3.5 w-3.5 ${resetting ? "animate-spin" : ""}`} />
                    Reset Logs &amp; Progress
                  </button>
                </div>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[#5f6368]">
                        <th className="py-2.5 pr-4 font-semibold">Timestamp</th>
                        <th className="py-2.5 pr-4 font-semibold">Actor</th>
                        <th className="py-2.5 pr-4 font-semibold">Action</th>
                        <th className="py-2.5 font-semibold">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.auditLogs.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-6 text-center text-[#5f6368]">
                            No audit logs recorded yet.
                          </td>
                        </tr>
                      ) : (
                        data.auditLogs.map((log) => (
                          <tr key={log.id}>
                            <td className="whitespace-nowrap py-2.5 pr-4 text-[#5f6368]">
                              {formatTs(log.created_at)}
                            </td>
                            <td className="py-2.5 pr-4 font-medium text-[#202124]">
                              {log.actor_id}
                            </td>
                            <td className="py-2.5 pr-4">
                              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#3c4043]">
                                {log.action}
                              </span>
                            </td>
                            <td className="max-w-xs truncate py-2.5 font-mono text-[11px] text-[#5f6368]">
                              {JSON.stringify(log.details)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 2: AMBASSADOR MANAGEMENT */}
          {activeTab === "ambassadors" && (
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs space-y-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-lg font-bold text-[#202124]">Ambassador Management</h2>
                  <p className="text-xs text-[#5f6368]">
                    Showing {filteredAmbassadors.length} of {data.ambassadors.length} eligible
                    ambassadors
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {data.submissionsSheet.writeConfigured &&
                    data.submissionsSheet.pendingSheetSync > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          setBanner(null);
                          const res = await fetch("/api/admin/submissions/sync", { method: "POST" });
                          const json = (await res.json()) as {
                            syncedCount?: number;
                            failedCount?: number;
                            error?: string;
                          };
                          if (!res.ok || (json.failedCount && json.failedCount > 0)) {
                            setBanner({
                              type: "error",
                              text:
                                json.error ||
                                "Google Sheet sync failed. Check your Apps Script Web App settings.",
                            });
                          } else {
                            setBanner({
                              type: "success",
                              text: `Synced ${json.syncedCount || 0} link submission(s) to Google Sheet.`,
                            });
                            await reloadOverview();
                          }
                        }}
                        className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-[#1e8e3e] hover:bg-emerald-100 cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Sync Pending Links ({data.submissionsSheet.pendingSheetSync})
                      </button>
                    )}
                  <a
                    href="/api/admin/export?type=ambassadors"
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1a73e8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1557b0]"
                  >
                    <Download className="h-4 w-4" />
                    Export Ambassadors &amp; Links (.xlsx)
                  </a>
                  <button
                    type="button"
                    onClick={handleResetAll}
                    disabled={resetting}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-[#b3261e] hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                  >
                    <RotateCcw className={`h-3.5 w-3.5 ${resetting ? "animate-spin" : ""}`} />
                    Reset All
                  </button>
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-4">
                <div className="relative md:col-span-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5f6368]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setAmbPage(1);
                    }}
                    placeholder="Search name or email..."
                    className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs focus:border-[#1a73e8] focus:outline-none"
                  />
                </div>
                <select
                  value={collegeFilter}
                  onChange={(e) => {
                    setCollegeFilter(e.target.value);
                    setAmbPage(1);
                  }}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#1a73e8] focus:outline-none"
                >
                  <option value="all">All Colleges</option>
                  {data.filters.colleges.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={deptFilter}
                  onChange={(e) => {
                    setDeptFilter(e.target.value);
                    setAmbPage(1);
                  }}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#1a73e8] focus:outline-none"
                >
                  <option value="all">All Departments</option>
                  {data.filters.departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setAmbPage(1);
                  }}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#1a73e8] focus:outline-none"
                >
                  <option value="all">All Survey Statuses</option>
                  <option value="both_completed">Both Completed</option>
                  <option value="pre_only">Pre Survey Only</option>
                  <option value="post_only">Post Survey Only</option>
                  <option value="pending">Pending Both</option>
                </select>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[#5f6368]">
                      <th className="py-3 pr-4 font-semibold">Full Name</th>
                      <th className="py-3 pr-4 font-semibold">Email ID</th>
                      <th className="py-3 pr-4 font-semibold">Mobile</th>
                      <th className="py-3 pr-4 font-semibold">College</th>
                      <th className="py-3 pr-4 font-semibold">Department</th>
                      <th className="py-3 pr-4 font-semibold">Pre Survey</th>
                      <th className="py-3 pr-4 font-semibold">Step 2 Public Links</th>
                      <th className="py-3 pr-4 font-semibold">Post Survey</th>
                      <th className="py-3 font-semibold">Certificate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredAmbassadors.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-[#5f6368]">
                          No ambassadors match your current filters.
                        </td>
                      </tr>
                    ) : (
                      filteredAmbassadors
                        .slice((ambPage - 1) * PAGE_SIZE, ambPage * PAGE_SIZE)
                        .map((amb) => (
                        <tr key={amb.id} className="hover:bg-slate-50/70">
                          <td className="py-3 pr-4 font-semibold text-[#202124]">{amb.fullName}</td>
                          <td className="py-3 pr-4 text-[#5f6368]">{amb.email}</td>
                          <td className="py-3 pr-4 text-[#5f6368]">{amb.mobileNumber || "—"}</td>
                          <td className="py-3 pr-4 text-[#5f6368]">{amb.collegeName || "—"}</td>
                          <td className="py-3 pr-4 text-[#5f6368]">{amb.department || "—"}</td>
                          <td className="py-3 pr-4">
                            {amb.preSurveyStatus === "completed" ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-[#1e8e3e]">
                                <CheckCircle2 className="h-3 w-3" />
                                Completed
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-700">
                                <Clock className="h-3 w-3" />
                                Pending
                              </span>
                            )}
                          </td>
                          <td className="py-3 pr-4">
                            {amb.geminiPlan2027Link ? (
                              <div className="flex flex-wrap gap-1.5">
                                <a
                                  href={amb.geminiPlan2027Link}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#1a73e8] hover:underline"
                                >
                                  2027 Chat
                                </a>
                                {amb.generatedImageDriveLink && (
                                  <a
                                    href={amb.generatedImageDriveLink}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:underline"
                                  >
                                    Image Drive
                                  </a>
                                )}
                                {amb.googleDocsPublicLink && (
                                  <a
                                    href={amb.googleDocsPublicLink}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#1e8e3e] hover:underline"
                                  >
                                    Docs
                                  </a>
                                )}
                                {amb.lyriaChatLink && (
                                  <a
                                    href={amb.lyriaChatLink}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="rounded-md bg-purple-50 px-2 py-0.5 text-[11px] font-semibold text-purple-700 hover:underline"
                                  >
                                    Lyria Chat
                                  </a>
                                )}
                                {amb.lyriaMp3DriveLink && (
                                  <a
                                    href={amb.lyriaMp3DriveLink}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:underline"
                                  >
                                    MP3 Drive
                                  </a>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-3 pr-4">
                            {amb.postSurveyStatus === "completed" ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-[#1e8e3e]">
                                <CheckCircle2 className="h-3 w-3" />
                                Completed
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-700">
                                <Clock className="h-3 w-3" />
                                Pending
                              </span>
                            )}
                          </td>
                          <td className="py-3">
                            {amb.certificateId ? (
                              <span className="font-mono text-[11px] font-semibold text-[#1a73e8]">
                                {amb.certificateId}
                              </span>
                            ) : amb.certificateEligible ? (
                              <span className="font-semibold text-[#1e8e3e]">Unlocked</span>
                            ) : (
                              <span className="text-slate-400">Locked</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {filteredAmbassadors.length > PAGE_SIZE && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-[#5f6368]">
                  <span>
                    Showing {(ambPage - 1) * PAGE_SIZE + 1}–
                    {Math.min(ambPage * PAGE_SIZE, filteredAmbassadors.length)} of{" "}
                    {filteredAmbassadors.length}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={ambPage <= 1}
                      onClick={() => setAmbPage((p) => Math.max(1, p - 1))}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1 font-semibold text-[#202124] hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      Previous
                    </button>
                    <span>
                      Page {ambPage} / {Math.ceil(filteredAmbassadors.length / PAGE_SIZE)}
                    </span>
                    <button
                      type="button"
                      disabled={ambPage * PAGE_SIZE >= filteredAmbassadors.length}
                      onClick={() => setAmbPage((p) => p + 1)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1 font-semibold text-[#202124] hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* TAB 3: EXCEL MANAGEMENT */}
          {activeTab === "excel" && (
            <div className="space-y-6">
              <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-lg font-bold text-[#202124]">Live Excel Source</h2>
                    <p className="text-xs text-[#5f6368]">
                      Supports direct .xlsx/.csv links, Google Sheets links, and OneDrive/SharePoint
                      links.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSyncExcel}
                      disabled={syncingExcel}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#34a853] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1e8e3e] disabled:opacity-60 cursor-pointer"
                    >
                      <RefreshCw className={`h-4 w-4 ${syncingExcel ? "animate-spin" : ""}`} />
                      {syncingExcel ? "Synchronizing..." : "Sync Excel Now"}
                    </button>
                    <button
                      type="button"
                      onClick={handleResetAll}
                      disabled={resetting}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-[#b3261e] hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCcw className={`h-3.5 w-3.5 ${resetting ? "animate-spin" : ""}`} />
                      Reset All
                    </button>
                  </div>
                </div>

                <form onSubmit={handleSaveExcelUrl} className="space-y-3">
                  <label className="block text-xs font-semibold uppercase tracking-wide text-[#5f6368]">
                    Configured Excel URL
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="url"
                      required
                      value={excelUrlInput}
                      onChange={(e) => setExcelUrlInput(e.target.value)}
                      placeholder="https://..."
                      className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1a73e8] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={savingExcelUrl}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1a73e8] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1557b0] disabled:opacity-60 cursor-pointer"
                    >
                      <Save className="h-4 w-4" />
                      {savingExcelUrl ? "Saving..." : "Save URL"}
                    </button>
                  </div>
                </form>

                <div className="grid gap-4 sm:grid-cols-4 pt-2">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <div className="text-[11px] font-semibold uppercase text-[#5f6368]">
                      Sync Status
                    </div>
                    <div
                      className={`mt-1 text-sm font-bold uppercase ${
                        data.excel.stats.status === "success"
                          ? "text-[#1e8e3e]"
                          : data.excel.stats.status === "failed"
                            ? "text-[#b3261e]"
                            : "text-[#5f6368]"
                      }`}
                    >
                      {data.excel.stats.status}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <div className="text-[11px] font-semibold uppercase text-[#5f6368]">
                      Imported Records
                    </div>
                    <div className="mt-1 text-lg font-bold text-[#202124]">
                      {data.excel.stats.importedCount}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <div className="text-[11px] font-semibold uppercase text-[#5f6368]">
                      Duplicate Emails
                    </div>
                    <div className="mt-1 text-lg font-bold text-amber-700">
                      {data.excel.stats.duplicateCount}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <div className="text-[11px] font-semibold uppercase text-[#5f6368]">
                      Invalid Rows
                    </div>
                    <div className="mt-1 text-lg font-bold text-[#b3261e]">
                      {data.excel.stats.invalidCount}
                    </div>
                  </div>
                </div>

                <div className="text-xs text-[#5f6368]">
                  <strong>Last Successful / Attempted Sync:</strong>{" "}
                  {formatTs(data.excel.stats.lastSyncedAt)}
                  {data.excel.stats.errorMessage && (
                    <div className="mt-2 rounded-xl border border-red-200 bg-red-50 p-3 text-[#b3261e]">
                      {data.excel.stats.errorMessage}
                    </div>
                  )}
                </div>

                {(data.excel.stats.duplicateEmails.length > 0 ||
                  data.excel.stats.invalidRows.length > 0) && (
                  <div className="grid gap-4 md:grid-cols-2">
                    {data.excel.stats.duplicateEmails.length > 0 && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs">
                        <div className="font-bold text-amber-900">Duplicate Email Records</div>
                        <ul className="mt-2 list-disc pl-4 space-y-1 text-amber-800">
                          {data.excel.stats.duplicateEmails.map((em, i) => (
                            <li key={`${em}-${i}`}>{em}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {data.excel.stats.invalidRows.length > 0 && (
                      <div className="rounded-xl border border-red-200 bg-red-50/70 p-4 text-xs">
                        <div className="font-bold text-[#b3261e]">Invalid Rows Skipped</div>
                        <ul className="mt-2 list-disc pl-4 space-y-1 text-[#b3261e]">
                          {data.excel.stats.invalidRows.map((row, i) => (
                            <li key={i}>
                              Row {row.row}: {row.reason}
                              {row.email ? ` (${row.email})` : ""}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 4: SURVEY MANAGEMENT */}
          {activeTab === "surveys" && (
            <div className="space-y-6">
              <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-lg font-bold text-[#202124]">Survey Access & URLs</h2>
                    <p className="text-xs text-[#5f6368]">
                      Control Post Survey availability and external Google Form destinations.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleTogglePostSurvey}
                      disabled={savingSurvey}
                      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-white transition cursor-pointer ${
                        data.surveySettings.postSurvey.isUnlocked
                          ? "bg-amber-600 hover:bg-amber-700"
                          : "bg-[#34a853] hover:bg-[#1e8e3e]"
                      }`}
                    >
                      {data.surveySettings.postSurvey.isUnlocked ? (
                        <>
                          <Lock className="h-4 w-4" />
                          Lock Post Survey
                        </>
                      ) : (
                        <>
                          <Unlock className="h-4 w-4" />
                          Unlock Post Survey
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleResetAll}
                      disabled={resetting}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-[#b3261e] hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCcw className={`h-3.5 w-3.5 ${resetting ? "animate-spin" : ""}`} />
                      Reset All
                    </button>
                  </div>
                </div>

                <form onSubmit={handleSaveSurveyUrls} className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-[#5f6368]">
                      Pre Survey URL (Always Unlocked)
                    </label>
                    <input
                      type="url"
                      required
                      value={preUrlInput}
                      onChange={(e) => setPreUrlInput(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1a73e8] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-[#5f6368]">
                      Post Survey URL (Currently{" "}
                      {data.surveySettings.postSurvey.isUnlocked ? "Unlocked" : "Locked"})
                    </label>
                    <input
                      type="url"
                      required
                      value={postUrlInput}
                      onChange={(e) => setPostUrlInput(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1a73e8] focus:outline-none"
                    />
                  </div>
                  <div className="md:col-span-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
                    Changing a survey URL automatically resets all completion records for that
                    survey back to <strong>Pending</strong> and re-locks certificates until
                    ambassadors submit the updated form.
                  </div>
                  <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3">
                    <a
                      href="/api/admin/export?type=attendance"
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#202124] hover:bg-slate-50"
                    >
                      <Download className="h-4 w-4" />
                      Export Attendance Report (.xlsx)
                    </a>
                    <button
                      type="submit"
                      disabled={savingSurvey}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#1a73e8] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1557b0] disabled:opacity-60 cursor-pointer"
                    >
                      <Save className="h-4 w-4" />
                      Save Survey URLs
                    </button>
                  </div>
                </form>
              </section>

              <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-[#202124]">
                      Step 2 Public Link Submissions ({data.submissionsSheet.totalSubmissions})
                    </h3>
                    <p className="text-xs text-[#5f6368]">
                      All 5 verified Step 2 links (2027 Plan Chat, Generated Image Drive Link, Public
                      Google Docs, Lyria Chat, and Public Drive MP3) are stored in the portal and
                      included in your Excel exports.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href="/api/admin/export?type=ambassadors"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#34a853] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1e8e3e]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download Excel with Links (.xlsx)
                    </a>
                  </div>
                </div>

                <details className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <summary className="cursor-pointer text-xs font-semibold text-[#202124]">
                    Optional: Connect Live Google Sheet Auto-Writer (Apps Script)
                  </summary>
                  <p className="mt-2 text-xs text-[#5f6368]">
                    If you also want automatic live writes into Google Sheets, deploy{" "}
                    <code>google-apps-script/drive-gemini-sheet-writer.gs</code> as a Web App and
                    save the URL + Secret below.
                  </p>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setBanner(null);
                      setSavingSheetWriter(true);
                      try {
                        const res = await fetch("/api/admin/submissions/config", {
                          method: "PUT",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            webhookUrl: sheetWebhookUrl,
                            writeSecret: sheetWriteSecret,
                          }),
                        });
                        const json = (await res.json()) as { error?: string };
                        if (!res.ok) {
                          setBanner({
                            type: "error",
                            text: json.error || "Failed to save Google Sheet writer settings.",
                          });
                          return;
                        }
                        const syncRes = await fetch("/api/admin/submissions/sync", {
                          method: "POST",
                        });
                        const syncJson = (await syncRes.json()) as {
                          syncedCount?: number;
                          failedCount?: number;
                          error?: string;
                        };
                        if (syncJson.failedCount && syncJson.error) {
                          setBanner({
                            type: "error",
                            text: `Saved settings, but sync reported: ${syncJson.error}`,
                          });
                        } else {
                          setBanner({
                            type: "success",
                            text: `Google Sheet writer saved and synced ${syncJson.syncedCount || 0} pending submission(s)!`,
                          });
                        }
                        await reloadOverview();
                      } finally {
                        setSavingSheetWriter(false);
                      }
                    }}
                    className="mt-3 grid gap-3 md:grid-cols-2"
                  >
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wide text-[#5f6368]">
                        Apps Script Web App URL
                      </label>
                      <input
                        type="url"
                        required
                        value={sheetWebhookUrl}
                        onChange={(e) => setSheetWebhookUrl(e.target.value)}
                        placeholder="https://script.google.com/macros/s/.../exec"
                        className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs focus:border-[#1a73e8] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wide text-[#5f6368]">
                        GOOGLE_SHEET_WRITE_SECRET
                      </label>
                      <input
                        type="password"
                        required
                        value={sheetWriteSecret}
                        onChange={(e) => setSheetWriteSecret(e.target.value)}
                        placeholder="Same secret set in Apps Script Properties"
                        className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs focus:border-[#1a73e8] focus:outline-none"
                      />
                    </div>
                    <div className="md:col-span-2 flex justify-end">
                      <button
                        type="submit"
                        disabled={savingSheetWriter}
                        className="inline-flex items-center gap-2 rounded-xl bg-[#1a73e8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1557b0] disabled:opacity-60 cursor-pointer"
                      >
                        <Save className="h-3.5 w-3.5" />
                        {savingSheetWriter ? "Saving & Syncing..." : "Save & Sync Pending Links"}
                      </button>
                    </div>
                  </form>
                </details>
              </section>

              <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
                <h3 className="text-base font-bold text-[#202124]">
                  Verified Attendance Timestamps
                </h3>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[#5f6368]">
                        <th className="py-2.5 pr-4 font-semibold">Ambassador</th>
                        <th className="py-2.5 pr-4 font-semibold">Email</th>
                        <th className="py-2.5 pr-4 font-semibold">Pre Survey Verified At</th>
                        <th className="py-2.5 font-semibold">Post Survey Verified At</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.ambassadors
                        .slice((attPage - 1) * PAGE_SIZE, attPage * PAGE_SIZE)
                        .map((amb) => (
                        <tr key={amb.id}>
                          <td className="py-2.5 pr-4 font-medium text-[#202124]">{amb.fullName}</td>
                          <td className="py-2.5 pr-4 text-[#5f6368]">{amb.email}</td>
                          <td className="py-2.5 pr-4">
                            {amb.preSubmittedAt ? (
                              <span className="text-[#1e8e3e] font-medium">
                                {formatTs(amb.preSubmittedAt)}
                              </span>
                            ) : (
                              <span className="text-slate-400">Pending</span>
                            )}
                          </td>
                          <td className="py-2.5">
                            {amb.postSubmittedAt ? (
                              <span className="text-[#1e8e3e] font-medium">
                                {formatTs(amb.postSubmittedAt)}
                              </span>
                            ) : (
                              <span className="text-slate-400">Pending</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {data.ambassadors.length > PAGE_SIZE && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-[#5f6368]">
                    <span>
                      Showing {(attPage - 1) * PAGE_SIZE + 1}–
                      {Math.min(attPage * PAGE_SIZE, data.ambassadors.length)} of{" "}
                      {data.ambassadors.length}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={attPage <= 1}
                        onClick={() => setAttPage((p) => Math.max(1, p - 1))}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1 font-semibold text-[#202124] hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      >
                        Previous
                      </button>
                      <span>
                        Page {attPage} / {Math.ceil(data.ambassadors.length / PAGE_SIZE)}
                      </span>
                      <button
                        type="button"
                        disabled={attPage * PAGE_SIZE >= data.ambassadors.length}
                        onClick={() => setAttPage((p) => p + 1)}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1 font-semibold text-[#202124] hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 5: CERTIFICATE MANAGEMENT */}
          {activeTab === "certificates" && (
            <div className="space-y-6">
              <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs space-y-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-lg font-bold text-[#202124]">
                      Certificate Template & Placement
                    </h2>
                    <p className="text-xs text-[#5f6368]">
                      Upload a PNG, JPG/JPEG, or PDF template and position the Ambassador Name
                      (rendered in Google Sans Bold).
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#1a73e8] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1557b0]">
                      <Upload className="h-4 w-4" />
                      {uploadingTemplate ? "Uploading..." : "Upload Template"}
                      <input
                        type="file"
                        accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
                        onChange={handleUploadTemplate}
                        disabled={uploadingTemplate}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleResetAll}
                      disabled={resetting}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-[#b3261e] hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCcw className={`h-3.5 w-3.5 ${resetting ? "animate-spin" : ""}`} />
                      Reset All
                    </button>
                  </div>
                </div>

                {/* Live Template Preview */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="mb-3 flex items-center justify-between text-xs text-[#5f6368]">
                    <span>
                      Current Template:{" "}
                      <strong>{certConfig.templateFileName || "None uploaded yet"}</strong>
                    </span>
                    {certConfig.uploadedAt && (
                      <span>Uploaded {formatTs(certConfig.uploadedAt)}</span>
                    )}
                  </div>

                  {certConfig.templatePath ? (
                    <div className="relative mx-auto w-full max-w-3xl overflow-hidden rounded-xl border border-slate-300 bg-white shadow-inner aspect-[1.414/1]">
                      {certConfig.templateMimeType === "application/pdf" ? (
                        <iframe
                          src={`/api/admin/certificates/template?v=${templatePreviewBuster}#toolbar=0`}
                          title="PDF Template Preview"
                          className="h-full w-full pointer-events-none"
                        />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={`/api/admin/certificates/template?v=${templatePreviewBuster}`}
                          alt="Certificate Template Preview"
                          className="h-full w-full object-contain"
                        />
                      )}

                      {/* Live Placement Overlay (Full Name Only) */}
                      <div
                        style={{
                          left: `${certConfig.name.xPercent}%`,
                          top: `${certConfig.name.yPercent}%`,
                          color: certConfig.name.color,
                          fontSize: `${Math.max(10, Math.round(certConfig.name.fontSize * 0.65))}px`,
                          fontFamily: "'CertificateGoogleSans', sans-serif",
                          transform:
                            certConfig.name.align === "center"
                              ? "translate(-50%, -50%)"
                              : certConfig.name.align === "right"
                                ? "translate(-100%, -50%)"
                                : "translate(0%, -50%)",
                        }}
                        className="pointer-events-none absolute whitespace-nowrap rounded border border-dashed border-blue-400/70 bg-white/40 px-1.5 py-0.5 font-bold"
                      >
                        Sample Ambassador Name
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white py-14 text-center text-xs text-[#5f6368]">
                      <Sparkles className="mb-2 h-8 w-8 text-[#1a73e8]" />
                      Upload your PNG, JPG, or PDF certificate template to preview text placement.
                    </div>
                  )}
                </div>

                {/* Placement Controls (Full Name Only) */}
                <div className="max-w-md">
                  {(() => {
                    const key = "name" as const;
                    const p = certConfig.name;
                    return (
                      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wide text-[#202124]">
                            Full Name Placement
                          </span>
                          <span className="text-[11px] font-medium text-[#1a73e8]">
                            GoogleSans-Bold.ttf
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <label className="space-y-1">
                            <span className="text-[#5f6368]">X (%)</span>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={p.xPercent}
                              onChange={(e) =>
                                updatePlacementField(key, { xPercent: Number(e.target.value) })
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[#5f6368]">Y (%)</span>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={p.yPercent}
                              onChange={(e) =>
                                updatePlacementField(key, { yPercent: Number(e.target.value) })
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[#5f6368]">Font Size</span>
                            <input
                              type="number"
                              min={6}
                              max={120}
                              value={p.fontSize}
                              onChange={(e) =>
                                updatePlacementField(key, { fontSize: Number(e.target.value) })
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-[#5f6368]">Align</span>
                            <select
                              value={p.align}
                              onChange={(e) =>
                                updatePlacementField(key, {
                                  align: e.target.value as "left" | "center" | "right",
                                })
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5"
                            >
                              <option value="left">Left</option>
                              <option value="center">Center</option>
                              <option value="right">Right</option>
                            </select>
                          </label>
                          <label className="col-span-2 flex items-center justify-between pt-1">
                            <span className="text-[#5f6368]">Text Color</span>
                            <input
                              type="color"
                              value={p.color}
                              onChange={(e) => updatePlacementField(key, { color: e.target.value })}
                              className="h-7 w-14 cursor-pointer rounded border border-slate-300"
                            />
                          </label>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleSavePlacement}
                    disabled={savingPlacement}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#34a853] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1e8e3e] disabled:opacity-60 cursor-pointer"
                  >
                    <Save className="h-4 w-4" />
                    {savingPlacement ? "Saving..." : "Save Placement Settings"}
                  </button>
                </div>
              </section>

              {/* Eligible & Generated Certificates Table */}
              <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs">
                <h3 className="text-base font-bold text-[#202124]">
                  Eligible & Issued Certificates ({completedAmbassadorsList.length})
                </h3>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[#5f6368]">
                        <th className="py-2.5 pr-4 font-semibold">Full Name</th>
                        <th className="py-2.5 pr-4 font-semibold">Email</th>
                        <th className="py-2.5 pr-4 font-semibold">Certificate ID</th>
                        <th className="py-2.5 pr-4 font-semibold">Issued At</th>
                        <th className="py-2.5 font-semibold">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {completedAmbassadorsList.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-[#5f6368]">
                            No ambassadors have completed both surveys yet.
                          </td>
                        </tr>
                      ) : (
                        completedAmbassadorsList.map((amb) => (
                          <tr key={amb.id}>
                            <td className="py-2.5 pr-4 font-semibold text-[#202124]">
                              {amb.fullName}
                            </td>
                            <td className="py-2.5 pr-4 text-[#5f6368]">{amb.email}</td>
                            <td className="py-2.5 pr-4 font-mono text-[11px] font-semibold text-[#1a73e8]">
                              {amb.certificateId || "Not generated yet"}
                            </td>
                            <td className="py-2.5 pr-4 text-[#5f6368]">
                              {formatTs(amb.certificateIssuedAt)}
                            </td>
                            <td className="py-2.5">
                              <button
                                type="button"
                                onClick={() => handleRegenerateCertificate(amb.id)}
                                disabled={regeneratingId === amb.id}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#202124] hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                              >
                                <RefreshCw
                                  className={`h-3 w-3 ${
                                    regeneratingId === amb.id ? "animate-spin" : ""
                                  }`}
                                />
                                {amb.certificateId ? "Regenerate" : "Generate"}
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
