"use client";

import {
  Loading03Icon,
  WaveTriangleIcon,
} from "@hugeicons-pro/core-bulk-rounded";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";

import {
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandTabs,
} from "@/components/ui/cmdk";
import { Cover } from "@/components/ui/cover";
import { Notice } from "@/components/ui/notice";
import { type LibraryMatches, search as searchLibrary } from "@/lib/db/queries";
import { useDebounced } from "@/lib/debounce";
import { useLoad } from "@/lib/load";
import { playFrom } from "@/lib/playback";
import { cn } from "@/lib/utils";

// @hiaaryan: Module scope rather than a provider: the palette is mounted once for the whole
// app, and the sidebar and the homepage field both need to reach it from different branches.
let open = false;
const listeners = new Set<() => void>();

function setOpen(next: boolean) {
  if (open === next) return;

  open = next;
  for (const listener of listeners) listener();
}

export function openSearch() {
  setOpen(true);
}

function useSearchOpen() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => open,
    () => false,
  );
}

// @hiaaryan: The search a result set belongs to, so a result set can be told apart from one
// that is still being fetched for a newer search.
type Loaded = LibraryMatches & { key: string };

// @hiaaryan: Hoisted, so no match is the same object every render.
const NONE: Loaded = { key: "", albums: [], songs: [] };

// @hiaaryan: Enough to choose from, and the ceiling on what one search costs.
const LIMIT = 6;

// @hiaaryan: Long enough that a typed word is one query rather than one per letter.
const DEBOUNCE_MS = 250;

// @hiaaryan: Narrowing only. Both halves are fetched either way, so switching is instant and
// costs no query — the filter decides what is shown, not what is asked for.
const FILTERS = [
  { value: "all", label: "All" },
  { value: "albums", label: "Albums" },
  { value: "songs", label: "Songs" },
];

// @hiaaryan: The library palette. Mounted once in the app shell; opened with `openSearch`.
// @hiaaryan: One row for both kinds of match: the art, then a name over who made it.
function Match({
  cover,
  name,
  by,
}: {
  cover: string | null;
  name: string | null;
  by: string | null;
}) {
  return (
    <>
      <Cover src={cover} className="size-10 rounded-lg" />
      <div className="flex w-full flex-col overflow-hidden mask-r-from-70% text-nowrap">
        <p className="text-xs font-medium text-foreground">{name}</p>
        <p className="text-xs text-foreground/50">{by}</p>
      </div>
    </>
  );
}

export function Search() {
  const router = useRouter();
  const isOpen = useSearchOpen();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");

  const typed = query.trim();
  const search = useDebounced(typed, DEBOUNCE_MS);

  // @hiaaryan: Matched in SQLite and capped there. Nothing is read until something is typed,
  // so opening the palette costs no query and the library is never held in the page.
  const results =
    useLoad<Loaded>(search, async () => {
      if (!search) return NONE;

      return { key: search, ...(await searchLibrary(search, LIMIT)) };
    }) ?? NONE;

  // @hiaaryan: Either the debounce is still holding what was typed, or the query for it has not
  // come back. Carrying the key on the results is what makes the second half knowable — the page
  // holds the previous search's rows until the new ones land, and they look identical otherwise.
  const searching = !!typed && (typed !== search || results.key !== search);

  const albums = filter === "songs" ? [] : results.albums;
  const songs = filter === "albums" ? [] : results.songs;

  return (
    <CommandDialog
      open={isOpen}
      label="Search your library"
      shouldFilter={false}
      expanded={!!typed}
      onOpenChange={(next) => {
        setOpen(next);
        // @hiaaryan: Reopening starts clean rather than on the last search's results.
        if (!next) {
          setQuery("");
          setFilter("all");
        }
      }}
    >
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder="Search your library"
      />

      {/* @hiaaryan: Always mounted, so the popup's height never changes and nothing has to
          animate a box. Only opacity and blur move; the stack's transform does the travelling.
          Same 300ms as the slide, so the card and the field settle on the same beat.

          On the card itself, never on a wrapper around it: an *ancestor* below full opacity
          isolates its subtree, leaving the card's own `backdrop-filter` nothing of the page to
          sample until the fade ends. An element's own opacity does not do that to itself. */}
      <CommandList
        beam={searching}
        header={
          <CommandTabs value={filter} onChange={setFilter} options={FILTERS} />
        }
        className={cn(
          "transition-[opacity,filter] duration-300 ease-apple",
          typed
            ? "opacity-100 blur-none"
            : "pointer-events-none opacity-0 blur-md",
        )}
      >
        {/* @hiaaryan: The lyrics card's two states, word for word in shape: a spinner while it
            looks, the same flat notice when it finds nothing. */}
        {searching ? (
          <Notice icon={{ name: Loading03Icon, className: "animate-spin" }}>
            We are searching your library for matches.
          </Notice>
        ) : albums.length === 0 && songs.length === 0 ? (
          <Notice icon={{ name: WaveTriangleIcon }}>
            We could not find anything in your library for now.
          </Notice>
        ) : null}

        {!searching && albums.length > 0 ? (
          <CommandGroup heading="Albums">
            {albums.map((album) => (
              <CommandItem
                key={album.id}
                value={`album-${album.id}`}
                onSelect={() => {
                  setOpen(false);
                  router.push(`/albums/view?id=${album.id}`);
                }}
              >
                <Match
                  cover={album.cover}
                  name={album.name}
                  by={album.artist}
                />
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}

        {!searching && songs.length > 0 ? (
          <CommandGroup heading="Songs">
            {songs.map((song, index) => (
              <CommandItem
                key={song.id}
                value={`song-${song.id}`}
                onSelect={() => {
                  setOpen(false);
                  // @hiaaryan: Queues the rest of the matches; the library is not loaded to queue past them.
                  void playFrom(songs, index);
                }}
              >
                <Match cover={song.cover} name={song.name} by={song.artist} />
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
      </CommandList>
    </CommandDialog>
  );
}
