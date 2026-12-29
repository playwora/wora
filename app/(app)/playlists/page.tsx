"use client";

import { Delete02Icon, PlayIcon } from "@hugeicons-pro/core-solid-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback } from "react";

import { CHIP, PageHeader } from "@/components/layout/page-header";
import { TrackMenu } from "@/components/layout/track-menu";
import { TrackRow } from "@/components/layout/track-row";
import {
  createPlaylist,
  deletePlaylist,
  getPlaylists,
  getPlaylistSongs,
  type LibrarySong,
  type Playlist,
} from "@/lib/db/queries";
import { useLoad } from "@/lib/load";
import { playFrom } from "@/lib/playback";
import { cn, convertTime } from "@/lib/utils";

// @hiaaryan: Hoisted, so what has not loaded is the same array every render.
const NO_LISTS: Playlist[] = [];
const NO_SONGS: LibrarySong[] = [];

// @hiaaryan: Every playlist, or with `?id=` the songs of one.
function Playlists() {
  const router = useRouter();
  const id = Number(useSearchParams().get("id"));

  const playlists = useLoad("playlists", getPlaylists) ?? NO_LISTS;
  const songs =
    useLoad(id, async () => (id ? await getPlaylistSongs(id) : NO_SONGS)) ??
    NO_SONGS;
  const playlist = playlists.find((each) => each.id === id);

  // @hiaaryan: Stable, so a row's props do not change when the page re-renders.
  const play = useCallback(
    (index: number) => void playFrom(songs, index),
    [songs],
  );
  const open = useCallback(
    (index: number) => router.push(`/playlists?id=${playlists[index].id}`),
    [router, playlists],
  );

  if (!playlist)
    return (
      <div className="flex w-full flex-col gap-10">
        <PageHeader
          title="Playlists"
          subtitle={`${playlists.length} playlists`}
        />

        <form
          onSubmit={(event) => {
            event.preventDefault();

            const name = `${new FormData(event.currentTarget).get("name")}`;
            if (name.trim()) void createPlaylist(name.trim());
            event.currentTarget.reset();
          }}
        >
          <input
            name="name"
            placeholder="New playlist"
            autoComplete="off"
            className={cn(
              CHIP,
              "w-56 cursor-text outline-none placeholder:text-foreground/30",
            )}
          />
        </form>

        <div className="flex w-full flex-col">
          {playlists.map(({ id, name, songs }, index) => (
            <TrackRow
              key={id}
              name={name}
              artist={`${songs} ${songs === 1 ? "song" : "songs"}`}
              duration={null}
              note=""
              index={index}
              onSelect={open}
            />
          ))}
        </div>
      </div>
    );

  const total = songs.reduce((sum, song) => sum + (song.duration ?? 0), 0);

  return (
    <div className="flex w-full flex-col gap-10">
      <PageHeader
        title={playlist.name}
        subtitle={`${songs.length} ${songs.length === 1 ? "song" : "songs"} · ${convertTime(total)}`}
      />

      <div className="flex gap-2">
        <button
          type="button"
          disabled={songs.length === 0}
          onClick={() => void playFrom(songs, 0)}
          className={cn(
            CHIP,
            "disabled:pointer-events-none disabled:opacity-40",
          )}
        >
          <HugeiconsIcon icon={PlayIcon} size={14} />
          Play
        </button>
        {/* @hiaaryan: The one playlist the app makes itself, and so the one it keeps. */}
        {playlist.name === "Favourites" ? null : (
          <button
            type="button"
            onClick={() => {
              router.push("/playlists");
              void deletePlaylist(playlist.id);
            }}
            className={CHIP}
          >
            <HugeiconsIcon icon={Delete02Icon} size={14} />
            Delete
          </button>
        )}
      </div>

      <TrackMenu tracks={songs} playlist={playlist.id}>
        {songs.map((song, index) => (
          <TrackRow
            key={song.id}
            name={song.name}
            artist={song.artist}
            duration={song.duration}
            cover={song.cover}
            index={index}
            onSelect={play}
          />
        ))}
      </TrackMenu>
    </div>
  );
}

export default function PlaylistsPage() {
  return (
    <Suspense fallback={null}>
      <Playlists />
    </Suspense>
  );
}
