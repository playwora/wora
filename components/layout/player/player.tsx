"use client";

import {
  Loading03Icon,
  WaveTriangleIcon,
} from "@hugeicons-pro/core-bulk-rounded";
import { useEffect, useRef, useState } from "react";

import {
  commands,
  type FileTags,
  type MusicTags,
  type TrackMetadata,
} from "@/bindings";
import { useTauriEvent } from "@/lib/events";
import { log } from "@/lib/logger";
import { fetchLyrics, type Lyrics } from "@/lib/lyrics";

import { View } from "../lyrics/lyrics";
import { PlainView } from "../lyrics/plain";
import { Queue } from "../queue";
import { Panel, PanelNotice } from "./panel";
import { type PanelKind, Toolbar } from "./toolbar";
import { Transport } from "./transport";

function Player() {
  const [music, setMusic] = useState<MusicTags>({
    title: "--------",
    artist: "----",
    album: { name: "Unknown Album", artist: "Unknown Artist", year: 0 },
    track: 0,
    disc: 0,
  });
  const [file, setFile] = useState<FileTags>();
  const [cover, setCover] = useState<TrackMetadata["cover"]>(null);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(1);
  // @hiaaryan: `undefined` is "never looked up", `null` is "looked up, nothing there".
  const [lyrics, setLyrics] = useState<Lyrics | null>();
  const [panel, setPanel] = useState<PanelKind>(null);
  const [currentPath, setCurrentPath] = useState<string>();

  // @hiaaryan: The track the UI is meant to be showing, so a slower reply can be told apart.
  const wanted = useRef<string>(undefined);

  // @hiaaryan: The backend has no volume getter, so the UI asserts its own once the player is up.
  const levelled = useRef(false);

  useTauriEvent<{ path: string }>("track-change", async ({ path }) => {
    wanted.current = path;
    setCurrentPath(path);

    const metadata = await commands.metadata(path, true);

    // @hiaaryan: Reads vary per file, so skipping twice can land these out of order.
    if (metadata.status !== "ok" || wanted.current !== path) return;

    // @hiaaryan: Cleared, not fetched: the lookup waits for the card to be opened.
    setLyrics(undefined);
    setFile(metadata.data.file[0]);
    setCover(metadata.data.cover);
    setMusic(metadata.data.tags[0]);
    setPlaying(true);

    if (!levelled.current) {
      levelled.current = true;
      void commands.volume(volume);
    }
  });

  // @hiaaryan: While the handle is held the user owns `position`; nothing else may write it.
  const scrubbing = useRef(false);

  // @hiaaryan: The backend is the source of truth: a pause can start at the OS controls.
  useTauriEvent<{ playing: boolean; position: number }>(
    "playback-change",
    (payload) => {
      setPlaying(payload.playing);
      if (!scrubbing.current) setPosition(payload.position);
    },
  );

  // @hiaaryan: Keyed on the object, not the path: `currentPath` lands a render before the
  // tags do, so a path-keyed fetch would search using the previous track's title.
  const looked = useRef<FileTags>(undefined);

  // @hiaaryan: One lookup per track, and only for tracks whose lyrics someone asked to see.
  useEffect(() => {
    if (panel !== "lyrics" || !file || looked.current === file) return;
    looked.current = file;

    let cancelled = false;

    (async () => {
      try {
        const found = await fetchLyrics(music, file.duration ?? 0);
        if (!cancelled) setLyrics(found ?? null);
      } catch (error) {
        // @hiaaryan: Cleared so reopening the card tries again; otherwise one timeout is
        // permanent for this track, and the spinner never stops.
        log(`Lyrics lookup failed: ${error}`, "error");
        if (looked.current === file) looked.current = undefined;
        if (!cancelled) setLyrics(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [panel, file, music]);

  useEffect(() => {
    if (!playing) return;

    const interval = setInterval(async () => {
      if (scrubbing.current) return;

      const res = await commands.position();
      // @hiaaryan: Checked again: the drag can begin while this request is in flight.
      if (res.status === "ok" && !scrubbing.current) setPosition(res.data ?? 0);
    }, 1000);

    return () => clearInterval(interval);
  }, [playing]);

  // @hiaaryan: A track is loaded but not looked up yet, so a lookup is either running or about to.
  const fetching = !!file && lyrics === undefined;

  return (
    <>
      <Panel open={panel === "lyrics"} beam={fetching}>
        {/* @hiaaryan: Unmounted when closed: `Panel` only hides, and a mounted view keeps
            re-rendering every line each second as `time` ticks on a card nobody can see. */}
        {panel !== "lyrics" ? null : fetching ? (
          <PanelNotice icon={Loading03Icon} iconClassName="animate-spin">
            We are fetching the lyrics for this song.
          </PanelNotice>
        ) : !lyrics ? (
          <PanelNotice icon={WaveTriangleIcon}>
            We could not find any lyrics for this song for now.
          </PanelNotice>
        ) : lyrics.type === "plain" ? (
          <PlainView lyrics={lyrics.lyrics} />
        ) : (
          <View
            lyrics={lyrics.lyrics}
            time={position * 1000}
            onSeek={async (timeInSeconds) => {
              const response = await commands.seek(timeInSeconds);
              if (response.status === "ok") {
                setPosition(timeInSeconds);
              }
            }}
          />
        )}
      </Panel>

      <Panel open={panel === "queue"}>
        <Queue open={panel === "queue"} currentPath={currentPath} />
      </Panel>

      <div className="absolute right-0 bottom-10 left-0 z-999 mx-auto flex max-w-[45%] flex-col gap-2">
        <Toolbar
          file={file}
          volume={volume}
          setVolume={setVolume}
          panel={panel}
          setPanel={setPanel}
        />
        <Transport
          music={music}
          file={file}
          cover={cover}
          playing={playing}
          position={position}
          setPosition={setPosition}
          onScrub={(active) => {
            scrubbing.current = active;
          }}
        />
      </div>
    </>
  );
}

export { Player };
