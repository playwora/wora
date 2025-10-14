import * as esbuild from "esbuild";

await esbuild.build({
  entryPoints: ["server/index.ts"],
  platform: "node",
  bundle: true,
  format: "cjs",
  outfile: ".build/server.cjs",
  banner: { js: "/* bundled for pkg */" },
});
