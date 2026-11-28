import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["exceljs", "pdf-lib", "bcryptjs"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
