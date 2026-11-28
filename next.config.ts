import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["exceljs", "pdf-lib", "@pdf-lib/fontkit", "bcryptjs"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
