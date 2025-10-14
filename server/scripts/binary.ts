import { execSync } from "child_process";
import fs from "fs";

const ext = process.platform === "win32" ? ".exe" : "";

const rustInfo = execSync("rustc -vV", { encoding: "utf-8" });

const match = rustInfo.match(/host: (\S+)/);
if (!match) {
  throw new Error("Failed to determine platform target triple");
}

const targetTriple = match[1];

fs.renameSync(
  `.build/server${ext}`,
  `src-tauri/binaries/server-${targetTriple}${ext}`
);
