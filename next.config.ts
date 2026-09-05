import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

const internalHost = process.env.TAURI_DEV_HOST || "localhost";

/** @type {import('next').NextConfig} */
const nextConfig: NextConfig = {
  // Ensure Next.js uses SSG instead of SSR
  // https://nextjs.org/docs/pages/building-your-application/deploying/static-exports
  output: "export",
  distDir: "./out",
  // Note: This feature is required to use the Next.js Image component in SSG mode.
  // See https://nextjs.org/docs/messages/export-image-api for different workarounds.
  images: {
    unoptimized: true,
  },
  // Configure assetPrefix or else the server won't properly resolve your assets.
  assetPrefix: isProd ? undefined : `http://${internalHost}:3000`,
  experimental: {
    // The icon set is a barrel re-exporting thousands of modules. Turbopack
    // already tree-shakes it out of the production bundle — measured
    // byte-identical with and without this — but dev builds do not tree-shake
    // aggressively, so the barrel is compiled on cold start and HMR. This
    // rewrites each named import to its own deep path, and makes the
    // production result declared rather than dependent on the bundler
    // continuing to get it right.
    optimizePackageImports: ["@hugeicons-pro/core-bulk-rounded"],
  },
};

export default nextConfig;
