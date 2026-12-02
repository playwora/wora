/**
 * Helpers for building URLs to local files served by the main process's
 * `wora://` protocol. Always go through these instead of concatenating
 * "wora://" + path: unencoded paths break on characters like `#`, `?` and `%`.
 */

export const DEFAULT_COVER = "/coverArt.png";

export const fileUrl = (filePath: string) =>
  `wora://${encodeURIComponent(filePath)}`;

/** URL for a cover/image path, falling back to a placeholder when missing. */
export const coverUrl = (
  imagePath: string | null | undefined,
  fallback: string = DEFAULT_COVER,
) => {
  if (!imagePath || imagePath === "null" || imagePath === "undefined") {
    return fallback;
  }
  if (imagePath.includes("://") || imagePath.startsWith("data:")) {
    return imagePath;
  }
  return fileUrl(imagePath);
};

/** Short quality label, e.g. "24/96", "16/44.1", or "320 kbps". */
export const formatQuality = (song: {
  lossless?: boolean | null;
  bitDepth?: number | null;
  sampleRate?: number | null;
  bitrate?: number | null;
}) => {
  if (song?.lossless && song.sampleRate) {
    const khz = song.sampleRate / 1000;
    const rate = Number.isInteger(khz) ? khz.toString() : khz.toFixed(1);
    return song.bitDepth ? `${song.bitDepth}/${rate}` : `${rate} kHz`;
  }
  if (song?.bitrate) return `${Math.round(song.bitrate / 1000)} kbps`;
  return null;
};

export const isHiRes = (song: {
  lossless?: boolean | null;
  bitDepth?: number | null;
  sampleRate?: number | null;
}) =>
  !!song?.lossless &&
  ((song.bitDepth ?? 0) > 16 || (song.sampleRate ?? 0) > 48000);
