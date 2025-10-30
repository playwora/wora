import { log } from "@/lib/logger";
import { invoke } from "@tauri-apps/api/core";

export async function metadata(files: string[]): Promise<any> {
  try {
    return await invoke("read", { paths: files });
  } catch (err) {
    log(String(err), "error");
  } finally {
    log("Scan completed", "info");
  }
}
