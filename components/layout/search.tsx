"use client";

import {
  Loading03Icon,
  WaveTriangleIcon,
} from "@hugeicons-pro/core-bulk-rounded";
import hotkeys from "hotkeys-js";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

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

// @hiaaryan: Module scope: the sidebar and the shortcut reach the palette from outside its branch.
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

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

// @hiaaryan: The search a result set belongs to, to tell it from one still being fetched.
type Loaded = LibraryMatches & { key: string };

const NONE: Loaded = { key: "", albums: [], songs: [] };

const LIMIT = 6;

const DEBOUNCE_MS = 250;

// @hiaaryan: Narrowing only: both halves are fetched either way, so switching costs no query.
const FILTERS = [
  { value: "all", label: "All" },
  { value: "albums", label: "Albums" },
  { value: "songs", label: "Songs" },
];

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
        <p className="text-xs font-medium">{name}</p>
        <p className="text-xs text-foreground/50">{by}</p>
      </div>
    </>
  );
}

export function Search() {
  const router = useRouter();
  const isOpen = useSyncExternalStore(
    subscribe,
    () => open,
    () => false,
  );
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");

  // @hiaaryan: Prevented, so a web view with a find bar of its own does not open that as well.
  useEffect(() => {
    const summon = (event: KeyboardEvent) => {
      event.preventDefault();
      openSearch();
    };

    // @hiaaryan: In a field too, the palette's own included, or the find bar opens from there.
    hotkeys.filter = () => true;
    hotkeys("ctrl+f,command+f", summon);

    return () => hotkeys.unbind("ctrl+f,command+f", summon);
  }, []);

  const typed = query.trim();
  const search = useDebounced(typed, DEBOUNCE_MS);

  // @hiaaryan: Nothing is read until something is typed, so opening the palette costs no query.
  const results =
    useLoad<Loaded>(search, async () => {
      if (!search) return NONE;

      return { key: search, ...(await searchLibrary(search, LIMIT)) };
    }) ?? NONE;

  // @hiaaryan: The debounce still holds what was typed, or its query is out: the key tells the
  // second.
  const searching = !!typed && (typed !== search || results.key !== search);

  const albums = filter === "songs" ? [] : results.albums;
  const songs = filter === "albums" ? [] : results.songs;

  return (
    <CommandDialog
      open={isOpen}
      label="Search your library"
      expanded={!!typed}
      onOpenChange={(next) => {
        setOpen(next);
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

      {/* @hiaaryan: Always mounted, so the popup keeps its height. Faded here: a faded ancestor
          breaks the blur. */}
      <CommandList
        header={
          <CommandTabs value={filter} onChange={setFilter} options={FILTERS} />
        }
        className={cn(
          "transition-[opacity,filter] duration-300 ease-out",
          typed
            ? "opacity-100 blur-none"
            : "pointer-events-none opacity-0 blur-md",
        )}
      >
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
