"use client";

import { emit } from "@tauri-apps/api/event";
import { useEffect } from "react";

import { commands, type Repeat } from "@/bindings";

import { saved } from "./saved";

// @hiaaryan: Tracks queued after the one picked; each costs a decoder on the audio thread.
const QUEUE_AHEAD = 50;

const [useShuffle, saveShuffle, shuffling] = saved("wora:shuffle", false);
const [useRepeat, saveRepeat, repeating] = saved<Repeat>("wora:repeat", "off");

export { useRepeat, useShuffle };

// @hiaaryan: The list the queue was last made from, which is the order shuffle is undone to.
let source: string[] = [];

// @hiaaryan: The albums queued whole, each by the tracks it brought: how the queue card
// tells one from songs that only happen to follow one another. One with `covers` is a playlist.
type Queued = { name: string; covers?: string[] };
const albums: (Queued & { paths: Set<string> })[] = [];

// @hiaaryan: For each place in a queue, the queued album it is part of and where in it.
// Tracks of one that are no longer side by side, as after a shuffle, are songs again.
export function albumsIn(paths: string[]) {
  const of = (path: string) => albums.find((album) => album.paths.has(path));
  const places: ((Queued & { size: number; place: number }) | undefined)[] = [];

  for (let start = 0, end = 1; start < paths.length; start = end, end++) {
    const album = of(paths[start]);
    while (album && of(paths[end]) === album) end++;

    for (let at = start; album && end - start > 1 && at < end; at++) {
      const { name, covers } = album;
      places[at] = { name, covers, size: end - start, place: at - start };
    }
  }

  return places;
}

// @hiaaryan: What follows `path`: the rest of the list, or all of the others in any order.
// Repeating all, the list comes round to its start and ends at the track before `path`.
function after(path: string, shuffle: boolean, repeat = repeating()) {
  const at = source.indexOf(path);
  const round = repeat === "all" ? source.slice(0, at) : [];
  const rest = shuffle
    ? source.filter((other) => other !== path)
    : [...source.slice(at + 1), ...round];

  // @hiaaryan: Fisher-Yates, the one shuffle in which every order is as likely as another.
  for (let last = shuffle ? rest.length - 1 : 0; last > 0; last--) {
    const pick = Math.floor(Math.random() * (last + 1));
    [rest[last], rest[pick]] = [rest[pick], rest[last]];
  }

  return rest.slice(0, QUEUE_AHEAD - 1);
}

// @hiaaryan: Replaces the queue with the track picked and what follows it, the way both lists
// play.
export async function playFrom(
  tracks: { path: string | null }[],
  index: number,
) {
  const path = tracks[index]?.path;
  if (!path) return;

  source = tracks.flatMap((track) => track.path ?? []);
  albums.length = 0;
  await commands.replace([path, ...after(path, shuffling())]);
}

// @hiaaryan: Joins the end of the queue, and of the list a shuffle is undone to. Named,
// the tracks went in as that album, or with `covers` as that playlist.
export async function enqueue(
  tracks: { path: string | null }[],
  album?: string,
  covers?: string[],
) {
  const paths = tracks.flatMap((track) => track.path ?? []);

  if (album) albums.push({ name: album, covers, paths: new Set(paths) });
  source.push(...paths);
  await commands.append(paths);
  await emit("queue-change");
}

// @hiaaryan: The queue as its card rearranged it, from the track sounding at `index`.
// Tracks taken out leave the list a shuffle is undone to as well.
export async function follow(queue: string[], index: number, gone: string[]) {
  const paths = queue.slice(index + 1);

  for (const path of gone) {
    const at = source.lastIndexOf(path);
    if (at !== -1) source.splice(at, 1);
  }

  // @hiaaryan: In order, the list takes the new order too, or the next repeat undoes it.
  if (!shuffling()) {
    const next = new Set(paths);
    source = source.filter((path) => !next.has(path));
    source.splice(source.indexOf(queue[index]) + 1, 0, ...paths);
  }

  await commands.upcoming(paths);
}

// @hiaaryan: What would follow the track playing, which carries on. Nothing, if it is not
// of the list the queue was made from.
async function upcoming(shuffle: boolean, repeat?: Repeat) {
  const queue = await commands.queue();
  const path = queue.status === "ok" && queue.data.paths[queue.data.index];

  return path && source.includes(path) ? after(path, shuffle, repeat) : null;
}

// @hiaaryan: Both save last, so the queue card reads the new order when it hears of them.
export async function shuffle(on: boolean) {
  const paths = await upcoming(on);

  if (paths) await commands.upcoming(paths);
  saveShuffle(on);
}

const NEXT: Record<Repeat, Repeat> = { off: "all", all: "one", one: "off" };

export async function cycleRepeat() {
  const mode = NEXT[repeating()];

  // @hiaaryan: A list in order gains or loses its way round; a shuffled one holds it all.
  await commands.repeat(mode, shuffling() ? null : await upcoming(false, mode));
  saveRepeat(mode);
}

// @hiaaryan: The backend starts with no repeat, so it is told of one that was saved.
export function useSavedRepeat() {
  useEffect(() => {
    if (repeating() !== "off") void commands.repeat(repeating(), null);
  }, []);
}
