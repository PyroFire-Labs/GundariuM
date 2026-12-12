import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactCompiler: true,
  async redirects() {
    if (process.env.GUNDARIUM_PUBLIC_DEMO !== "1") return [];

    return [{ source: "/demo", destination: "/arena", permanent: false }];
  },
};

export default nextConfig;
