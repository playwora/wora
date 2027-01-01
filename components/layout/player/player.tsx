"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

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
import { FADE_IN } from "@/lib/motion";
import { useOutput } from "@/lib/output";
import { useSavedRepeat } from "@/lib/playback";

import { View } from "../lyrics/lyrics";
import { parseLRC, parseTimed } from "../lyrics/parse";
import { PlainView } from "../lyrics/plain";
import { Queue } from "../queue";
import { Fullscreen } from "./fullscreen";
import { Panel } from "./panel";
import { type PanelKind, Toolbar } from "./toolbar";
import { Transport } from "./transport";

const PEEK_MS = 120;

// @hiaaryan: Shown before anything has played, and for a file that carries no tags.
const UNTAGGED: MusicTags = {
  title: "--------",
  artist: "----",
  album: { name: "Unknown Album", artist: "Unknown Artist", year: 0 },
  track: 0,
  disc: 0,
};

export function Player() {
  const [music, setMusic] = useState(UNTAGGED);
  const [file, setFile] = useState<FileTags>();
  const [cover, setCover] = useState<TrackMetadata["cover"]>(null);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(1);
  // @hiaaryan: `undefined` is "never looked up", `null` is "looked up, nothing there".
  const [lyrics, setLyrics] = useState<Lyrics | null>();
  // @hiaaryan: Hovering the seek bar counts as asking to see this track's lyrics.
  const [preview, setPreview] = useState<string>();
  const [peeked, setPeeked] = useState(false);
  const [panel, setPanel] = useState<PanelKind>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const output = useOutput();
  useSavedRepeat();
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

    // @hiaaryan: A track that advances on its own sends no `playback-change`, so `position` is
    // reset here.
    if (!scrubbing.current) setPosition(0);

    const metadata = await commands.metadata(path);

    // @hiaaryan: Reads vary per file, so skipping twice can land these out of order.
    if (metadata.status !== "ok" || wanted.current !== path) return;

    // @hiaaryan: Cleared, not fetched: the lookup waits for the card to be opened.
    setLyrics(undefined);
    setPeeked(false);
    setPreview(undefined);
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

  // @hiaaryan: Every way `position` moves ends up in this state, so one effect keeps the lyric
  // clock honest.
  useEffect(() => syncClock(position, playing), [position, playing]);

  // @hiaaryan: Kept awake while reading lyrics in full screen; left paused, it should sleep as
  // usual.
  const watching = fullscreen && playing;

  useEffect(() => {
    if (!watching) return;

    void commands.awake(true);

    return () => void commands.awake(false);
  }, [watching]);

  // @hiaaryan: Keyed on the object, not the path: `currentPath` lands a render before the
  // tags do, so a path-keyed fetch would search using the previous track's title.
  const looked = useRef<FileTags>(undefined);

  const reading = fullscreen || panel === "lyrics";

  // @hiaaryan: One lookup per track, and only for tracks whose lyrics someone asked to see.
  useEffect(() => {
    if (!(reading || peeked) || !file || looked.current === file) return;
    looked.current = file;

    // @hiaaryan: Kept unless the track moved on: closing the card must not drop the answer,
    // as nothing would ask again.
    const mine = () => wanted.current === file.path;

    (async () => {
      try {
        const found = await fetchLyrics(music, file.duration ?? 0);
        if (mine()) setLyrics(found ?? null);
      } catch (error) {
        // @hiaaryan: Cleared so reopening the card tries again, or one timeout is permanent for
        // this track.
        log(`Lyrics lookup failed: ${error}`, "error");
        if (looked.current === file) looked.current = undefined;
        if (mine()) setLyrics(null);
      }
    })();
  }, [reading, peeked, file, music]);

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

  // @hiaaryan: Stable: the lyric view is memoised, and the player re-renders every second.
  const seek = useCallback(async (timeInSeconds: number) => {
    const response = await commands.seek(timeInSeconds);
    if (response.status === "ok") setPosition(timeInSeconds);
  }, []);

  // @hiaaryan: Parsed here, not in the view: the seek bar's preview reads the same lines.
  const timed = useMemo(
    () =>
      lyrics?.type !== "synced"
        ? undefined
        : lyrics.lines
          ? parseTimed(lyrics.lines)
          : parseLRC(lyrics.lyrics),
    [lyrics],
  );

  // @hiaaryan: Only once the pointer rests: a line crossed in passing would re-render the player
  // mid-sweep.
  const peeking = useRef<ReturnType<typeof setTimeout>>(undefined);

  const peek = useCallback(
    (seconds: number | null) => {
      clearTimeout(peeking.current);
      peeking.current = setTimeout(
        () => {
          setPeeked(true);
          setPreview(
            seconds === null
              ? undefined
              : timed?.findLast((line) => line.start <= seconds * 1000)?.text,
          );
        },
        seconds === null ? 0 : PEEK_MS,
      );
    },
    [timed],
  );

  const expand = useCallback(() => setFullscreen(true), []);
  const collapse = useCallback(() => setFullscreen(false), []);

  const fetching = !!file && lyrics === undefined;

  // @hiaaryan: Unmounted when not shown: a hidden view keeps its timers and frame loop running.
  const words = !reading ? null : !lyrics ? (
    // @hiaaryan: One notice for both states, so the mark stops swaying instead of being swapped.
    // Fades in as the lyric views and the queue do when the card opens on them.
    <Notice loading={fetching} className={FADE_IN}>
      {fetching
        ? "We are fetching the lyrics for this song."
        : "We could not find any lyrics for this song for now."}
    </Notice>
  ) : !timed ? (
    <PlainView lyrics={lyrics.lyrics} big={fullscreen} />
  ) : (
    <View lyrics={timed} onSeek={seek} big={fullscreen} />
  );

  const scrub = useCallback((active: boolean) => {
    scrubbing.current = active;
  }, []);

  return (
    <>
      <Panel open={panel === "lyrics"}>{fullscreen ? null : words}</Panel>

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
          preview={preview}
          onExpand={expand}
          output={output}
        />
        <Transport
          music={music}
          file={file}
          cover={cover}
          playing={playing}
          position={position}
          setPosition={setPosition}
          onScrub={scrub}
          onPreview={peek}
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
