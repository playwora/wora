/*
 * One name per artist.
 *
 * Tags spell the same artist in different ways ("HOLY FAWN" on one album,
 * "Holy Fawn" on another, "Iver, Bon" vs "Bon Iver"), which splits them into
 * separate artists in the library. After each scan, spellings that compare
 * equal are checked and merged under one name:
 *
 *   1. MusicBrainz: look up a few of each spelling's albums. If they all lead
 *      to the same MusicBrainz artist, use that artist's name (MusicBrainz
 *      records names the way the artist officially writes them). If they lead
 *      to different artists, they're different bands and stay separate.
 *   2. Otherwise (offline, lookups off, not on MusicBrainz): the spelling the
 *      tags use on the most tracks.
 *
 * Decisions are cached in userData/artist-names.json, so MusicBrainz is asked
 * once per set of spellings.
 */

import { app } from "electron";
import fs from "fs";
import path from "path";
import { sqlite } from "./db/createDB";
import { findReleaseGroups, readArtworkSettings } from "./cover-art";
import { artistKeys, normalizeName, sameArtist } from "./names";

type Decision = {
  /** Name to use for every spelling, or null to leave them as they are. */
  name: string | null;
  source: "musicbrainz" | "tags" | "distinct";
  mbid?: string | null;
  checkedAt: string;
};

const CACHE_FILE = () => path.join(app.getPath("userData"), "artist-names.json");
const SKIP = new Set(["variousartists", "unknownartist", ""]);
const ALBUMS_TO_CHECK = 2; // per spelling

const readCache = (): Record<string, Decision> => {
  try {
    return JSON.parse(fs.readFileSync(CACHE_FILE(), "utf8"));
  } catch {
    return {};
  }
};

const writeCache = (cache: Record<string, Decision>) => {
  try {
    fs.writeFileSync(CACHE_FILE(), JSON.stringify(cache, null, 2));
  } catch {
    // non-critical
  }
};

type Spelling = { name: string; tracks: number };

/** Every artist spelling in the library with how many tracks use it. */
const spellings = (): Spelling[] =>
  sqlite
    .prepare(
      `SELECT name, SUM(n) AS tracks FROM (
         SELECT artist AS name, COUNT(*) AS n FROM songs WHERE artist IS NOT NULL GROUP BY artist
         UNION ALL
         SELECT a.artist AS name, COUNT(s.id) AS n
           FROM albums a LEFT JOIN songs s ON s.albumId = a.id
          WHERE a.artist IS NOT NULL GROUP BY a.artist
       ) GROUP BY name`,
    )
    .all() as Spelling[];

/** Spellings that refer to the same artist, as groups of two or more. */
export const findSpellingGroups = (): Spelling[][] => {
  const all = spellings().filter((s) => !SKIP.has(normalizeName(s.name)));
  const parent = all.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  // Two names are the same artist when their comparison keys overlap
  // (see artistKeys), so join everything that shares a key.
  const firstWithKey = new Map<string, number>();
  all.forEach((s, i) => {
    for (const k of artistKeys(s.name)) {
      const j = firstWithKey.get(k);
      if (j == null) firstWithKey.set(k, i);
      else parent[find(i)] = find(j);
    }
  });
  const groups = new Map<number, Spelling[]>();
  all.forEach((s, i) => groups.set(find(i), [...(groups.get(find(i)) || []), s]));
  return [...groups.values()].filter((g) => g.length > 1);
};

const groupKey = (g: Spelling[]) =>
  g
    .map((s) => s.name)
    .sort()
    .join("\u0000");

/** The spelling most tracks use; ties go to the one that isn't all caps. */
const byTags = (g: Spelling[]) =>
  [...g].sort(
    (a, b) =>
      b.tracks - a.tracks ||
      Number(a.name === a.name.toUpperCase()) - Number(b.name === b.name.toUpperCase()) ||
      a.name.localeCompare(b.name),
  )[0].name;

/** Ask MusicBrainz which artist each spelling's albums belong to. */
const byMusicBrainz = async (g: Spelling[]): Promise<Decision | null> => {
  const albumsOf = sqlite.prepare(
    `SELECT a.name AS album, COUNT(s.id) AS n FROM albums a LEFT JOIN songs s ON s.albumId = a.id
      WHERE a.artist = ? GROUP BY a.id ORDER BY n DESC LIMIT ${ALBUMS_TO_CHECK}`,
  );
  const ids = new Map<string, string>(); // MusicBrainz artist id -> name
  for (const s of g) {
    for (const { album } of albumsOf.all(s.name) as { album: string }[]) {
      if (!album || /^unknown album$/i.test(album)) continue;
      const groups = await findReleaseGroups(s.name, album); // throws when MusicBrainz is unreachable
      const artist = groups[0]?.artists.find((a) => sameArtist(a.name, s.name));
      if (artist) {
        ids.set(artist.id, artist.name);
        break; // one confirmed album per spelling is enough
      }
    }
  }
  const now = new Date().toISOString();
  if (ids.size > 1) return { name: null, source: "distinct", checkedAt: now };
  if (ids.size === 1) {
    const [[mbid, name]] = [...ids];
    return { name, mbid, source: "musicbrainz", checkedAt: now };
  }
  return null; // not on MusicBrainz
};

export type UnifyResult = { merged: { from: string[]; to: string; source: Decision["source"] }[] };

let running: Promise<UnifyResult> | null = null;

/** Merge artist spellings across albums and songs. Safe to call after every scan. */
export const unifyArtistNames = (log?: (msg: string) => void): Promise<UnifyResult> => {
  running ??= (async () => {
    const result: UnifyResult = { merged: [] };
    const groups = findSpellingGroups();
    if (!groups.length) return result;

    const cache = readCache();
    const online = readArtworkSettings().onlineLookup;
    const renameAlbums = sqlite.prepare(`UPDATE albums SET artist = ? WHERE artist = ?`);
    const renameSongs = sqlite.prepare(`UPDATE songs SET artist = ? WHERE artist = ?`);

    for (const g of groups) {
      const key = groupKey(g);
      let decision = cache[key];
      if (!decision) {
        let fromMb: Decision | null = null;
        let reachable = true;
        if (online) {
          try {
            fromMb = await byMusicBrainz(g);
          } catch (err: any) {
            reachable = false;
            log?.(`MusicBrainz unavailable for ${g.map((s) => s.name).join(" / ")}: ${err?.message || err}`);
          }
        }
        decision = fromMb ?? { name: byTags(g), source: "tags", checkedAt: new Date().toISOString() };
        // Only remember what MusicBrainz said (including "not found"); the
        // tag-count fallback is recomputed, so turning lookups on still asks.
        if (online && reachable) cache[key] = decision;
      }
      if (!decision.name) continue;

      const to = decision.name;
      const from = g.map((s) => s.name).filter((n) => n !== to);
      if (!from.length) continue;
      sqlite.transaction(() => {
        for (const name of from) {
          renameAlbums.run(to, name);
          renameSongs.run(to, name);
        }
      })();
      result.merged.push({ from, to, source: decision.source });
      log?.(`Merged artist ${from.map((n) => `"${n}"`).join(", ")} into "${to}" (${decision.source})`);
    }
    writeCache(cache);
    return result;
  })().finally(() => {
    running = null;
  });
  return running;
};
