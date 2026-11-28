"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  PictureInPicture2,
  Sparkles,
} from "lucide-react";

interface AmbassadorInfoPopupProps {
  gid?: string;
  ambassadorEmail?: string;
}

type PopupMode = "normal" | "minimized" | "maximized" | "hidden";

interface DocumentPiPApi {
  requestWindow: (opts: { width: number; height: number }) => Promise<Window>;
}

export function AmbassadorInfoPopup({
  gid = "12240",
  ambassadorEmail = "harikrishnadk2007@gmail.com",
}: AmbassadorInfoPopupProps) {
  const [mode, setMode] = useState<PopupMode>("normal");
  const [copiedField, setCopiedField] = useState<"gid" | "email" | null>(null);
  const [pipSupported, setPipSupported] = useState(false);

  useEffect(() => {
    setPipSupported(
      typeof window !== "undefined" && "documentPictureInPicture" in window
    );
  }, []);

  const handleCopy = async (value: string, field: "gid" | "email") => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = value;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }
    setCopiedField(field);
    setTimeout(() => {
      setCopiedField((prev) => (prev === field ? null : prev));
    }, 1800);
  };

  // Opens an always-on-top mini window in Chrome/Edge so it stays visible over external tabs
  const handlePopOutPiP = async () => {
    const pipApi = (window as unknown as { documentPictureInPicture?: DocumentPiPApi })
      .documentPictureInPicture;
    if (!pipApi) return;

    try {
      const pipWin = await pipApi.requestWindow({ width: 360, height: 220 });
      pipWin.document.head.innerHTML = `
        <title>Ambassador Info</title>
        <style>
          body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #f8f9fa; color: #202124; }
          .bar { height: 4px; background: linear-gradient(90deg, #ea4335, #fbbc04, #34a853, #1a73e8); }
          .wrap { padding: 14px; display: flex; flex-direction: column; gap: 10px; }
          .title { font-size: 11px; font-weight: 700; color: #1a73e8; letter-spacing: 0.06em; text-transform: uppercase; }
          .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 10px 12px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
          .lbl { font-size: 10px; font-weight: 700; color: #5f6368; text-transform: uppercase; }
          .val { font-size: 13px; font-weight: 700; word-break: break-all; }
          .btn { border: 0; border-radius: 8px; padding: 6px 10px; font-size: 11px; font-weight: 600; cursor: pointer; background: #1a73e8; color: #fff; white-space: nowrap; }
          .btn-sec { background: #fff; color: #1a73e8; border: 1px solid #bfdbfe; }
        </style>
      `;
      pipWin.document.body.innerHTML = `
        <div class="bar"></div>
        <div class="wrap">
          <div class="title">Ambassador Info</div>
          <div class="card">
            <div><div class="lbl">GID NO</div><div class="val" id="gidVal"></div></div>
            <button class="btn" id="copyGidBtn">Copy GID</button>
          </div>
          <div class="card">
            <div><div class="lbl">Ambassador Mail ID</div><div class="val" id="emailVal"></div></div>
            <button class="btn btn-sec" id="copyEmailBtn">Copy Email</button>
          </div>
        </div>
      `;
      const gidEl = pipWin.document.getElementById("gidVal");
      const emailEl = pipWin.document.getElementById("emailVal");
      if (gidEl) gidEl.textContent = gid;
      if (emailEl) emailEl.textContent = ambassadorEmail;

      const copyGidBtn = pipWin.document.getElementById("copyGidBtn");
      const copyEmailBtn = pipWin.document.getElementById("copyEmailBtn");
      copyGidBtn?.addEventListener("click", async () => {
        await pipWin.navigator.clipboard.writeText(gid);
        copyGidBtn.textContent = "Copied!";
        setTimeout(() => (copyGidBtn.textContent = "Copy GID"), 1500);
      });
      copyEmailBtn?.addEventListener("click", async () => {
        await pipWin.navigator.clipboard.writeText(ambassadorEmail);
        copyEmailBtn.textContent = "Copied!";
        setTimeout(() => (copyEmailBtn.textContent = "Copy Email"), 1500);
      });
    } catch {
      // Ignore user cancellation or unsupported PiP errors
    }
  };

  if (mode === "hidden") {
    return (
      <div className="fixed bottom-4 right-4 z-50">
        <button
          type="button"
          onClick={() => setMode("normal")}
          className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-white px-4 py-2.5 text-xs font-semibold text-[#1a73e8] shadow-lg transition hover:bg-blue-50 cursor-pointer"
        >
          <Eye className="h-4 w-4" />
          Restore Ambassador Info
        </button>
      </div>
    );
  }

  if (mode === "minimized") {
    return (
      <div className="fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-full border border-slate-200 bg-white/95 px-3.5 py-2 shadow-xl backdrop-blur-sm">
        <span className="inline-flex h-2 w-2 rounded-full bg-[#34a853]" />
        <span className="text-xs font-semibold text-[#202124]">GID: {gid}</span>
        <button
          type="button"
          onClick={() => handleCopy(gid, "gid")}
          title="Copy GID"
          className="rounded-full bg-blue-50 p-1.5 text-[#1a73e8] hover:bg-blue-100 cursor-pointer"
        >
          {copiedField === "gid" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => setMode("normal")}
          title="Maximize"
          className="rounded-full p-1.5 text-[#5f6368] hover:bg-slate-100 cursor-pointer"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setMode("hidden")}
          title="Hide"
          className="rounded-full p-1.5 text-[#5f6368] hover:bg-slate-100 cursor-pointer"
        >
          <EyeOff className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const widthClass =
    mode === "maximized"
      ? "w-[calc(100vw-1.5rem)] max-w-md sm:w-[440px]"
      : "w-[calc(100vw-2rem)] max-w-sm sm:w-[375px]";

  return (
    <aside
      aria-label="Ambassador Quick Reference"
      className={`fixed bottom-4 right-4 z-50 ${widthClass} overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_12px_40px_rgba(26,115,232,0.16)] transition-all duration-200`}
    >
      <div className="gsa-multicolor-line" />
      <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-blue-50/90 to-white px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#1a73e8]" />
          <span className="text-xs font-bold uppercase tracking-wider text-[#1a73e8]">
            Ambassador Info
          </span>
        </div>
        <div className="flex items-center gap-1">
          {pipSupported && (
            <button
              type="button"
              onClick={handlePopOutPiP}
              title="Pin floating window on top of external tabs"
              aria-label="Pop out floating window"
              className="rounded-lg p-1 text-[#1a73e8] transition hover:bg-blue-50 cursor-pointer"
            >
              <PictureInPicture2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setMode("minimized")}
            title="Minimize"
            aria-label="Minimize popup"
            className="rounded-lg p-1 text-[#5f6368] transition hover:bg-slate-100 hover:text-[#202124] cursor-pointer"
          >
            <Minimize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setMode(mode === "maximized" ? "normal" : "maximized")}
            title={mode === "maximized" ? "Restore size" : "Maximize"}
            aria-label={mode === "maximized" ? "Restore popup size" : "Maximize popup"}
            className="rounded-lg p-1 text-[#5f6368] transition hover:bg-slate-100 hover:text-[#202124] cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setMode("hidden")}
            title="Hide"
            aria-label="Hide popup"
            className="rounded-lg p-1 text-[#5f6368] transition hover:bg-slate-100 hover:text-[#202124] cursor-pointer"
          >
            <EyeOff className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="space-y-3 p-4">
        {mode === "maximized" && (
          <p className="rounded-xl bg-blue-50/70 px-3 py-2 text-xs text-[#3c4043]">
            Use these verified Google Student Ambassador details when filling out the Pre Survey or
            Post Survey forms.
          </p>
        )}

        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#5f6368]">
            GID NO
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="font-mono text-sm font-bold text-[#202124]">{gid}</span>
            <button
              type="button"
              onClick={() => handleCopy(gid, "gid")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1a73e8] px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-[#1557b0] cursor-pointer"
            >
              {copiedField === "gid" ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy GID
                </>
              )}
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#5f6368]">
            Ambassador Mail ID
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="break-all text-xs font-semibold text-[#202124]">
              {ambassadorEmail}
            </span>
            <button
              type="button"
              onClick={() => handleCopy(ambassadorEmail, "email")}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#1a73e8] transition hover:bg-blue-50 cursor-pointer"
            >
              {copiedField === "email" ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#34a853]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Email
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
