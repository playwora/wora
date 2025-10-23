import { readDir, type DirEntry } from "@tauri-apps/plugin-fs";

/**
 * Lists all files in the specified directory
 * @param directoryPath - The path to the directory to scan
 * @returns Promise<string[]> - Array of file paths
 */
export async function listFilesInDirectory(
  directoryPath: string
): Promise<string[]> {
  try {
    const entries = await readDir(directoryPath);
    const files: string[] = [];

    function collectFiles(entries: DirEntry[], currentPath: string) {
      for (const entry of entries) {
        const fullPath = currentPath
          ? `${currentPath}/${entry.name}`
          : entry.name;

        if (entry.isDirectory) {
          // It's a directory, recurse into it
          collectFiles(entries, fullPath);
        } else {
          // It's a file
          files.push(fullPath);
        }
      }
    }

    console.log(entries);

    collectFiles(entries, directoryPath);
    return files;
  } catch (error) {
    console.error(`Error reading directory ${directoryPath}:`, error);
    throw error;
  }
}
