/** @type {import('next').NextConfig} */
const path = require("path");

module.exports = {
  // Pin the workspace root; otherwise Next may pick up a lockfile from a
  // parent directory and warn about it.
  outputFileTracingRoot: path.join(__dirname, ".."),
  // Use output: 'export' since we're integrating with Electron
  output: "export",
  distDir: process.env.NODE_ENV === "production" ? "../app" : ".next",
  trailingSlash: true,
  images: {
    unoptimized: true, // Required for static export
    domains: ["lastfm.freetls.fastly.net"], // Allow Last.fm images
  },
  webpack: (config) => {
    return config;
  },
};
