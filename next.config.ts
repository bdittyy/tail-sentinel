import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // libSQL ships a native client. Keep it out of the webpack bundle.
  serverExternalPackages: ["@libsql/client"],
};

export default nextConfig;
