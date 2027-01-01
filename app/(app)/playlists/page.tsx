"use client";

import {
  Add01Icon,
  AddToListIcon,
  Delete02Icon,
  PlayIcon,
} from "@hugeicons-pro/core-solid-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { motion } from "motion/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback } from "react";

import { Hero } from "@/components/layout/hero";
import { CHIP, PageHeader } from "@/components/layout/page-header";
import { Tile } from "@/components/layout/tile";
import { TrackMenu } from "@/components/layout/track-menu";
import { TrackRow } from "@/components/layout/track-row";
import { Mosaic } from "@/components/ui/cover";
import { Notice } from "@/components/ui/notice";
import {
  createPlaylist,
  deletePlaylist,
  getPlaylists,
  getPlaylistSongs,
  type LibrarySong,
  type Playlist,
} from "@/lib/db/queries";
import { useLoad } from "@/lib/load";
import { arrive } from "@/lib/motion";
import { enqueue, playFrom } from "@/lib/playback";
import { cn } from "@/lib/utils";

// @hiaaryan: Hoisted, so what has not loaded is the same array every render.
const NO_LISTS: Playlist[] = [];
const NO_SONGS: LibrarySong[] = [];

// @hiaaryan: Every playlist, or with `?id=` the songs of one.
function Playlists() {
  const router = useRouter();
  const id = Number(useSearchParams().get("id"));

  const lists = useLoad("playlists", getPlaylists);
  const playlists = lists ?? NO_LISTS;
  const loaded = useLoad(id, async () =>
    id ? await getPlaylistSongs(id) : NO_SONGS,
  );
  const songs = loaded ?? NO_SONGS;
  const playlist = playlists.find((each) => each.id === id);

  // @hiaaryan: Stable, so a row's props do not change when the page re-renders.
  const play = useCallback(
    (index: number) => void playFrom(songs, index),
    [songs],
  );

  if (!playlist)
    return (
      <div className="flex w-full flex-col gap-10">
        <PageHeader
          title="Playlists"
          subtitle={`${playlists.length} playlists`}
        >
          {/* @hiaaryan: A chip to type a name into: return makes the playlist. */}
          <form
            onSubmit={(event) => {
              event.preventDefault();

              const name = `${new FormData(event.currentTarget).get("name")}`;
              if (name.trim()) void createPlaylist(name.trim());
              event.currentTarget.reset();
            }}
          >
            <label className={cn(CHIP, "cursor-text")}>
              <HugeiconsIcon icon={Add01Icon} size={14} />
              <input
                name="name"
                placeholder="New playlist"
                autoComplete="off"
                className="w-40 outline-none placeholder:text-foreground/30"
              />
            </label>
          </form>
        </PageHeader>

        <motion.div
          {...arrive(lists !== undefined)}
          className="grid w-full grid-cols-5 gap-10"
        >
          {playlists.map(({ id, name, covers }) => (
            <Tile
              key={id}
              name={name}
              onClick={() => router.push(`/playlists?id=${id}`)}
            >
              {/* @hiaaryan: Backed here alone, or the plate beneath shows through the gaps. */}
              <Mosaic
                covers={covers}
                className="size-full rounded-3xl bg-background"
              />
            </Tile>
          ))}
        </motion.div>
      </div>
    );

  return (
    <div className="flex w-full flex-col gap-10">
      <Hero
        kind="Playlist"
        title={playlist.name}
        songs={songs}
        covers={playlist.covers}
      >
        <button
          type="button"
          disabled={songs.length === 0}
          onClick={() => void playFrom(songs, 0)}
          className={CHIP}
        >
          <HugeiconsIcon icon={PlayIcon} size={14} />
          Play
        </button>
        {/* @hiaaryan: Goes in whole, as an album does, and the queue card shows it as a playlist. */}
        <button
          type="button"
          disabled={songs.length === 0}
          onClick={() => void enqueue(songs, playlist.name, playlist.covers)}
          className={CHIP}
        >
          <HugeiconsIcon icon={AddToListIcon} size={14} />
          Add to queue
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
      </Hero>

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

      {/* @hiaaryan: Only once read: before that, none is not yet known to be none. */}
      {loaded?.length === 0 ? (
        <Notice className="py-10">
          Nothing here yet. Right-click a song to add it.
        </Notice>
      ) : null}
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
