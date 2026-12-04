import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pg", "pg-query-stream", "unpdf"],
  experimental: { serverActions: { bodySizeLimit: "20mb" } },
};

export default nextConfig;
