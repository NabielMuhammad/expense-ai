import path from "node:path";
import type { NextConfig } from "next";

const isVercel = process.env["VERCEL"] === "1";
const enableStandalone =
  !isVercel &&
  (process.env["NEXT_OUTPUT_STANDALONE"] === "true" ||
    process.platform !== "win32");

const nextConfig: NextConfig = {
  ...(enableStandalone ? { output: "standalone" as const } : {}),
  poweredByHeader: false,
  turbopack: {
    root: path.resolve(__dirname),
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
