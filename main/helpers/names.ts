/* Comparing artist and album names written in different ways. */

export const normalizeName = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[([{]\s*\d{4}\s*[)\]}]/g, "") // (2014)
    .replace(/\s+-\s+\d{4}\s*$/, "") // " - 2014"
    .replace(/^\d{4}\s+-\s+/, "") // "2014 - "
    .replace(/^the\s+/, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "");

/**
 * Every comparison key an artist could be filed under, so these all match:
 *   "The Buried" / "Buried, The" / "Buried"
 *   "Bon Iver"   / "Iver, Bon"
 * Two names refer to the same artist if their key sets overlap.
 */
export const artistKeys = (name: string): Set<string> => {
  const keys = new Set<string>();
  const add = (s: string) => {
    const k = normalizeName(s);
    if (k) keys.add(k);
  };
  const base = name.trim();
  add(base);

  // Trailing article: "Buried, The" -> "The Buried"
  const article = base.match(/^(.+?),\s*(the|a|an)$/i);
  if (article) add(`${article[2]} ${article[1]}`);

  // Sort-name form: "Iver, Bon" -> "Bon Iver" (exactly one comma)
  const parts = base.split(",").map((p) => p.trim()).filter(Boolean);
  if (!article && parts.length === 2) add(`${parts[1]} ${parts[0]}`);

  return keys;
};

export const sameArtist = (a: string, b: string) => {
  const ka = artistKeys(a);
  for (const k of artistKeys(b)) if (ka.has(k)) return true;
  return false;
};

