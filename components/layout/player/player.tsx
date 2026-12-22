"use client";

import {
  Loading03Icon,
  WaveTriangleIcon,
} from "@hugeicons-pro/core-bulk-rounded";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  commands,
  type FileTags,
  type MusicTags,
  type TrackMetadata,
} from "@/bindings";
import { Notice } from "@/components/ui/notice";
import { syncClock } from "@/lib/clock";
import { useTauriEvent } from "@/lib/events";
import { log } from "@/lib/logger";
import { fetchLyrics, type Lyrics } from "@/lib/lyrics";

import { View } from "../lyrics/lyrics";
import { PlainView } from "../lyrics/plain";
import { Queue } from "../queue";
import { Fullscreen } from "./fullscreen";
import { Panel } from "./panel";
import { type PanelKind, Toolbar } from "./toolbar";
import { Transport } from "./transport";

// @hiaaryan: Shown before anything has played, and for a file that carries no tags.
const UNTAGGED: MusicTags = {
  title: "--------",
  artist: "----",
  album: { name: "Unknown Album", artist: "Unknown Artist", year: 0 },
  track: 0,
  disc: 0,
};

function Player() {
  const [music, setMusic] = useState(UNTAGGED);
  const [file, setFile] = useState<FileTags>();
  const [cover, setCover] = useState<TrackMetadata["cover"]>(null);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(1);
  // @hiaaryan: `undefined` is "never looked up", `null` is "looked up, nothing there".
  const [lyrics, setLyrics] = useState<Lyrics | null>();
  const [panel, setPanel] = useState<PanelKind>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [currentPath, setCurrentPath] = useState<string>();

  // @hiaaryan: The track the UI is meant to be showing, so a slower reply can be told apart.
  const wanted = useRef<string>(undefined);

  // @hiaaryan: The backend has no volume getter, so the UI asserts its own once the player is up.
  const levelled = useRef(false);

  // @hiaaryan: While the handle is held the user owns `position`; nothing else may write it.
  const scrubbing = useRef(false);

  useTauriEvent<{ path: string }>("track-change", async ({ path }) => {
    wanted.current = path;
    setCurrentPath(path);

    // @hiaaryan: A track that advances on its own sends no `playback-change`, so until the
    // next poll `position` is still the end of the last one — and the lyric clock with it.
    if (!scrubbing.current) setPosition(0);

    const metadata = await commands.metadata(path);

    // @hiaaryan: Reads vary per file, so skipping twice can land these out of order.
    if (metadata.status !== "ok" || wanted.current !== path) return;

    // @hiaaryan: Cleared, not fetched: the lookup waits for the card to be opened.
    setLyrics(undefined);
    setFile(metadata.data.file);
    setCover(metadata.data.cover);
    setMusic(metadata.data.tags ?? UNTAGGED);
    setPlaying(true);

    if (!levelled.current) {
      levelled.current = true;
      void commands.volume(volume);
    }
  });

  // @hiaaryan: The backend is the source of truth: a pause can start at the OS controls.
  useTauriEvent<{ playing: boolean; position: number }>(
    "playback-change",
    (payload) => {
      setPlaying(payload.playing);
      if (!scrubbing.current) setPosition(payload.position);
    },
  );

  // @hiaaryan: Every way `position` moves — the poll, a seek, a scrub, a new track — ends up
  // in this state, so one effect keeps the lyric clock honest for all of them.
  useEffect(() => syncClock(position, playing), [position, playing]);

  // @hiaaryan: Nobody touches the machine while reading lyrics in full screen, so it would
  // dim and sleep mid-song. Only while playing: left paused, it should sleep as usual.
  const watching = fullscreen && playing;

  useEffect(() => {
    if (!watching) return;

    void commands.awake(true);

    return () => void commands.awake(false);
  }, [watching]);

  // @hiaaryan: Keyed on the object, not the path: `currentPath` lands a render before the
  // tags do, so a path-keyed fetch would search using the previous track's title.
  const looked = useRef<FileTags>(undefined);

  // @hiaaryan: The lyrics are on screen in the card or in full screen, never in both.
  const reading = fullscreen || panel === "lyrics";

  // @hiaaryan: One lookup per track, and only for tracks whose lyrics someone asked to see.
  useEffect(() => {
    if (!reading || !file || looked.current === file) return;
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
  }, [reading, file, music]);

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

  // @hiaaryan: One identity for the life of the player. The lyric view is memoised, and an
  // inline handler would hand it a new prop on every one-second tick.
  const seek = useCallback(async (timeInSeconds: number) => {
    const response = await commands.seek(timeInSeconds);
    if (response.status === "ok") setPosition(timeInSeconds);
  }, []);

  // @hiaaryan: Stable, so the memoised toolbar is not handed a new prop every second.
  const expand = useCallback(() => setFullscreen(true), []);
  const collapse = useCallback(() => setFullscreen(false), []);

  // @hiaaryan: A track is loaded but not looked up yet, so a lookup is either running or about to.
  const fetching = !!file && lyrics === undefined;

  // @hiaaryan: Built once and placed in one of two homes. Unmounted when neither is showing
  // it: `Panel` only hides, and a mounted view keeps its line timers and its word frame loop
  // running on a card nobody can see — and two mounted views would run them twice.
  const words = !reading ? null : fetching ? (
    <Notice icon={{ name: Loading03Icon, className: "animate-spin" }}>
      We are fetching the lyrics for this song.
    </Notice>
  ) : !lyrics ? (
    <Notice icon={{ name: WaveTriangleIcon }}>
      We could not find any lyrics for this song for now.
    </Notice>
  ) : lyrics.type === "plain" ? (
    <PlainView lyrics={lyrics.lyrics} big={fullscreen} />
  ) : (
    <View
      lyrics={lyrics.lyrics}
      lines={lyrics.lines}
      onSeek={seek}
      big={fullscreen}
    />
  );

  // @hiaaryan: One function for both seek bars, so a drag on either holds the poll off.
  const scrub = useCallback((active: boolean) => {
    scrubbing.current = active;
  }, []);

  return (
    <>
      <Panel open={panel === "lyrics"} beam={fetching}>
        {fullscreen ? null : words}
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
          onExpand={expand}
        />
        <Transport
          music={music}
          file={file}
          cover={cover}
          playing={playing}
          position={position}
          setPosition={setPosition}
          onScrub={scrub}
          onExpand={expand}
        />
      </div>

      <Fullscreen
        open={fullscreen}
        onClose={collapse}
        music={music}
        file={file}
        cover={cover}
        playing={playing}
        position={position}
        setPosition={setPosition}
        onScrub={scrub}
      >
        {fullscreen ? words : null}
      </Fullscreen>
    </>
  );
}

export { Player };
