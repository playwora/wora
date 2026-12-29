"use client";

import { ContextMenu } from "@base-ui/react/context-menu";
import { Fragment, useRef, useState } from "react";

import {
  Glide,
  MENU,
  MENU_ITEM,
  MENU_RULE,
} from "@/components/layout/player/pill";
import {
  addToPlaylist,
  getPlaylists,
  type Playlist,
  removeFromPlaylist,
} from "@/lib/db/queries";
import { useLoad } from "@/lib/load";
import { enqueue } from "@/lib/playback";

type Track = { id: number; path: string | null };

const NONE: Playlist[] = [];

// @hiaaryan: A list of rows and the one menu they share, opened on whichever is right-clicked.
// `playlist` is the one the list shows, which a row can then be taken out of.
export function TrackMenu({
  tracks,
  playlist,
  ...props
}: {
  tracks: Track[];
  playlist?: number;
} & React.ComponentProps<"div">) {
  const [track, setTrack] = useState<Track>();
  const playlists = useLoad("playlists", getPlaylists) ?? NONE;

  // @hiaaryan: The row a menu is open on stays lit: the menu takes the pointer, so its hover
  // goes, and nothing else would say which row the menu is for.
  const lit = useRef<HTMLElement>(null);
  const light = (row: HTMLElement | null) => {
    lit.current?.removeAttribute("data-menu");
    row?.setAttribute("data-menu", "");
    lit.current = row;
  };

  return (
    <ContextMenu.Root onOpenChange={(open) => open || light(null)}>
      <ContextMenu.Trigger
        render={<div className="flex w-full flex-col" {...props} />}
        onContextMenu={(event) => {
          const row = (event.target as Element).closest<HTMLElement>(
            "[data-index]",
          );
          // @hiaaryan: Off a row there is nothing to act on, so the menu stays shut.
          if (!row) return event.preventBaseUIHandler();
          light(row);
          setTrack(tracks[Number(row.dataset.index)]);
        }}
      />

      <ContextMenu.Portal>
        <ContextMenu.Positioner className="z-9999">
          {track ? (
            <ContextMenu.Popup className={MENU}>
              <Glide />
              <ContextMenu.Item
                className={MENU_ITEM}
                onClick={() => track.path && void enqueue(track.path)}
              >
                Add to queue
              </ContextMenu.Item>

              {/* @hiaaryan: Favourites stands with the queue; the playlists made since come
                  under a line of their own. */}
              {playlists.map(({ id, name }, index) => (
                <Fragment key={id}>
                  <ContextMenu.Item
                    className={MENU_ITEM}
                    onClick={() =>
                      void (
                        id === playlist ? removeFromPlaylist : addToPlaylist
                      )(id, track.id)
                    }
                  >
                    {id === playlist ? "Remove from" : "Add to"} {name}
                  </ContextMenu.Item>
                  {name === "Favourites" && index < playlists.length - 1 ? (
                    <ContextMenu.Separator className={MENU_RULE} />
                  ) : null}
                </Fragment>
              ))}
            </ContextMenu.Popup>
          ) : null}
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
