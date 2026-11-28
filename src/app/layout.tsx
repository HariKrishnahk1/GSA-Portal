import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const jakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Google Student Ambassador Portal 2026",
  description:
    "Official Google Student Ambassador 2026 Portal for survey tracking, attendance verification, and certificate downloads.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={jakartaSans.variable}>
      <body className="font-[family-name:var(--font-jakarta),system-ui,-apple-system,sans-serif] antialiased text-[#202124]">
        {children}
      </body>
    </html>
  );
}
