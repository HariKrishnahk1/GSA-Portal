"use client";

import React from "react";
import Link from "next/link";
import { LogOut, ShieldCheck } from "lucide-react";

export function GsaLogo({ className = "w-8 h-8" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Google Student Ambassador Logo"
    >
      {/* Top 4-color geometric diamond/cap */}
      <path d="M32 6L10 21L32 34L43 27.5L22 15.5L32 9.5L32 6Z" fill="#4285F4" />
      <path d="M32 6L54 21L43 27.5L32 21V6Z" fill="#EA4335" />
      <path d="M54 21L32 34L25 29.8L43 19.2L54 21Z" fill="#FBBC04" />
      <path d="M10 21L32 34V27.5L16.5 18.2L10 21Z" fill="#34A853" />
      {/* Inner diamond accent */}
      <path d="M32 14L44 21L32 28L20 21L32 14Z" fill="#FFFFFF" />
      <path d="M32 16.5L39.5 21L32 25.5L24.5 21L32 16.5Z" fill="#EA4335" opacity="0.9" />
      {/* Graduation cap base */}
      <path
        d="M17 33V43.5C17 48.5 23.7 53 32 53C40.3 53 47 48.5 47 43.5V33L32 41.5L17 33Z"
        stroke="#4285F4"
        strokeWidth="4.2"
        strokeLinejoin="round"
        fill="#FFFFFF"
      />
      <path
        d="M17 33L32 41.5L47 33"
        stroke="#1A73E8"
        strokeWidth="3.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface GsaTopHeaderProps {
  subtitle?: string;
  rightBadgeText?: string;
  showLogout?: boolean;
  isAdmin?: boolean;
  onLogout?: () => void;
  loggingOut?: boolean;
}

export function GsaTopHeader({
  subtitle = "Ambassador Portal",
  rightBadgeText = "Task Submission",
  showLogout = false,
  isAdmin = false,
  onLogout,
  loggingOut = false,
}: GsaTopHeaderProps) {
  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 group">
          <GsaLogo className="h-7 w-7 shrink-0 transition-transform duration-200 group-hover:scale-105" />
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-[15px] font-semibold tracking-tight text-[#202124] sm:text-base">
              Google Student Ambassador
            </span>
            <span className="text-xs font-medium text-[#5f6368] sm:text-sm">{subtitle}</span>
          </div>
        </Link>

        <div className="flex items-center gap-2.5">
          {isAdmin && (
            <span className="hidden items-center gap-1 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-[#1a73e8] border border-blue-200 sm:inline-flex">
              <ShieldCheck className="h-3.5 w-3.5" />
              Admin Mode
            </span>
          )}
          <span className="gsa-pill-gradient hidden rounded-full px-3.5 py-1 text-xs font-semibold text-white shadow-sm sm:inline-flex">
            {rightBadgeText}
          </span>
          {showLogout && onLogout && (
            <button
              type="button"
              onClick={onLogout}
              disabled={loggingOut}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#3c4043] shadow-xs transition hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              {loggingOut ? "Signing out..." : "Sign out"}
            </button>
          )}
        </div>
      </div>
      <div className="gsa-multicolor-line" />
    </header>
  );
}

export function GsaHeroBanner({
  title = "Google Student Ambassador 2026",
  compact = false,
}: {
  title?: string;
  compact?: boolean;
}) {
  return (
    <section
      className={`gsa-hero-gradient relative overflow-hidden border-b border-blue-100/80 ${
        compact ? "py-7 sm:py-9" : "py-10 sm:py-14"
      }`}
    >
      {/* #Team Gemini Sticker (top-left) */}
      <div className="pointer-events-none absolute left-4 top-3 hidden sm:block md:left-10 md:top-5">
        <div className="-rotate-3 rounded-xl border border-slate-200/80 bg-white px-3.5 py-1.5 shadow-md">
          <div className="flex items-center gap-1 text-sm font-bold leading-tight text-[#202124]">
            <span>#Team</span>
            <span className="text-[#4285f4]">✦</span>
          </div>
          <div className="text-sm font-bold leading-tight text-[#202124]">Gemini</div>
          <div className="mt-1 rounded bg-[#1a73e8] px-1.5 py-0.5 text-[7px] font-semibold tracking-wide text-white">
            GOOGLE STUDENT AMBASSADOR
          </div>
        </div>
      </div>

      {/* Decorative Rocket (left) */}
      <svg
        viewBox="0 0 64 64"
        className="pointer-events-none absolute left-[17%] top-5 hidden h-12 w-12 opacity-90 md:block"
        fill="none"
      >
        <path
          d="M44 12C33 14 23 23 19 34L30 45C41 41 50 31 52 20L44 12Z"
          fill="#E8F0FE"
          stroke="#4285F4"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <circle cx="37" cy="27" r="4" fill="#8AB4F8" stroke="#1A73E8" strokeWidth="2" />
        <path d="M19 34L12 37L18 44L25 41" stroke="#4285F4" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M30 45L27 52L20 46L23 39" stroke="#4285F4" strokeWidth="2.2" strokeLinejoin="round" />
      </svg>

      {/* Decorative Sparkles */}
      <svg
        viewBox="0 0 24 24"
        className="pointer-events-none absolute left-[6%] bottom-5 hidden h-5 w-5 text-[#4285f4] opacity-75 sm:block"
        fill="none"
      >
        <path
          d="M12 2L14.2 9.8L22 12L14.2 14.2L12 22L9.8 14.2L2 12L9.8 9.8L12 2Z"
          fill="#E8F0FE"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      </svg>
      <svg
        viewBox="0 0 24 24"
        className="pointer-events-none absolute left-[24%] bottom-4 hidden h-5 w-5 text-[#4285f4] opacity-75 md:block"
        fill="none"
      >
        <path
          d="M12 2L14.2 9.8L22 12L14.2 14.2L12 22L9.8 14.2L2 12L9.8 9.8L12 2Z"
          fill="#E8F0FE"
          stroke="currentColor"
          strokeWidth="1.5"
        />
      </svg>

      {/* Decorative Equalizer Wave (bottom-left) */}
      <svg
        viewBox="0 0 36 24"
        className="pointer-events-none absolute left-[13%] bottom-2.5 hidden h-5 w-8 text-[#1a73e8] opacity-80 sm:block"
        fill="currentColor"
      >
        <rect x="2" y="9" width="3" height="6" rx="1.5" />
        <rect x="8" y="5" width="3" height="14" rx="1.5" />
        <rect x="14" y="2" width="3" height="20" rx="1.5" />
        <rect x="20" y="6" width="3" height="12" rx="1.5" />
        <rect x="26" y="10" width="3" height="5" rx="1.5" />
      </svg>

      {/* Decorative Pencil / Wand (right) */}
      <svg
        viewBox="0 0 48 48"
        className="pointer-events-none absolute right-[20%] top-5 hidden h-9 w-9 opacity-85 md:block"
        fill="none"
      >
        <path
          d="M32 10L38 16L18 36L10 38L12 30L32 10Z"
          fill="#E8F0FE"
          stroke="#4285F4"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <path d="M28 14L34 20" stroke="#1A73E8" strokeWidth="2" />
      </svg>

      {/* Decorative Pixel Dino (bottom-right) */}
      <svg
        viewBox="0 0 48 48"
        className="pointer-events-none absolute bottom-1 right-[9%] hidden h-14 w-14 opacity-90 sm:block"
        fill="none"
      >
        <path
          d="M24 6H38V16H32V18H36V20H28V26H32V30H30V28H28V36H24V42H26V44H21V36H17V44H14V42H16V36H12V32H8V24H12V28H16V22H20V16H24V6Z"
          fill="#D2E3FC"
          stroke="#1A73E8"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <rect x="27" y="9" width="2.5" height="2.5" fill="#1A73E8" />
      </svg>

      {/* Center Hero Title */}
      <div className="relative z-10 mx-auto flex max-w-4xl flex-col items-center justify-center px-4 text-center sm:flex-row sm:gap-4">
        <GsaLogo className="mb-2 h-11 w-11 sm:mb-0 sm:h-12 sm:w-12" />
        <h1 className="text-2xl font-semibold tracking-tight text-[#202124] sm:text-3xl md:text-[32px]">
          {title}
        </h1>
      </div>
    </section>
  );
}
