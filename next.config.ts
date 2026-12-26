import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

const internalHost = process.env.TAURI_DEV_HOST || "localhost";

const nextConfig: NextConfig = {
  // @hiaaryan: Static export, not SSR: Tauri loads the files itself and there is no server.
  output: "export",
  distDir: "./out",
  // @hiaaryan: The Image component has no optimiser to call in a static export.
  images: {
    unoptimized: true,
  },
  // @hiaaryan: Without assetPrefix the dev server won't properly resolve assets.
  assetPrefix: isProd ? undefined : `http://${internalHost}:3000`,
  experimental: {
    // @hiaaryan: Prod bundle measured byte-identical, but dev doesn't tree-shake the icon barrel.
    optimizePackageImports: [
      "@hugeicons-pro/core-solid-rounded",
      "@hugeicons-pro/core-bulk-rounded",
    ],
  },
};

export default nextConfig;
