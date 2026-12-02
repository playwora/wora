import Image from "next/image";
import Link from "next/link";
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IconAdjustmentsHorizontal,
  IconArrowsShuffle2,
  IconBrandLastfm,
  IconCheck,
  IconClock,
  IconHeart,
  IconInfoCircle,
  IconList,
  IconListTree,
  IconMessage,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerSkipBack,
  IconPlayerSkipForward,
  IconPlus,
  IconRepeat,
  IconRepeatOnce,
  IconRipple,
  IconVinyl,
  IconVolume,
  IconVolumeOff,
  IconX,
} from "@tabler/icons-react";
import { FixedSizeList as List } from "react-window";
import AutoSizer from "react-virtualized-auto-sizer";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import Lyrics from "@/components/main/lyrics";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import ErrorBoundary from "@/components/ErrorBoundary";
import {
  convertTime,
  findLyricIndex,
  isSyncedLyrics,
  parseLyrics,
  updateDiscordState,
  useAudioMetadata,
} from "@/lib/helpers";
import { POSITION_KEY, Song, usePlayer } from "@/context/playerContext";
import { scrobbleTrack, updateNowPlaying } from "@/lib/lastfm";
import { AudioEngine, computeGain, type ReplayGainMode } from "@/lib/audioEngine";
import { EqualizerDialog, openEqualizer, useEqSettings } from "@/components/main/equalizer";
import { coverUrl, fileUrl, formatQuality } from "@/lib/media";

const NotificationToast = ({ success, message }: { success: boolean; message: string }) => (
  <div className="flex w-fit items-center gap-2 text-xs">
    {success ? (
      <IconCheck className="text-green-400" stroke={2} size={16} />
    ) : (
      <IconX className="text-red-500" stroke={2} size={16} />
    )}
    {message}
  </div>
);

const readNumber = (key: string, fallback: number) => {
  if (typeof window === "undefined") return fallback;
  const n = parseFloat(localStorage.getItem(key) ?? "");
  return Number.isFinite(n) ? n : fallback;
};

export const REPLAYGAIN_KEY = "wora.replayGain";
export const readReplayGainMode = (): ReplayGainMode => {
  if (typeof window === "undefined") return "off";
  const v = localStorage.getItem(REPLAYGAIN_KEY);
  return v === "track" || v === "album" ? v : "off";
};

/* ------------------------------------------------------------------------ */
/* Seek bar: owns the fast-changing position state so the rest of the       */
/* player doesn't re-render several times per second.                        */
/* ------------------------------------------------------------------------ */

const SeekBar = memo(({ engine, songId }: { engine: AudioEngine; songId: number | undefined }) => {
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [dragValue, setDragValue] = useState<number | null>(null);

  useEffect(() => {
    setPosition(engine.position);
    setDuration(engine.duration);
    const offTime = engine.on("timeupdate", (p, d) => {
      setPosition(p);
      setDuration(d);
    });
    const offLoaded = engine.on("loaded", (d) => {
      setDuration(d);
      setPosition(engine.position);
    });
    return () => {
      offTime();
      offLoaded();
    };
  }, [engine, songId]);

  const shown = dragValue ?? position;

  return (
    <div className="relative flex h-full w-96 items-center px-4">
      <p className="absolute -left-8 tabular-nums">{convertTime(shown)}</p>
      <Slider
        value={[shown]}
        onValueChange={(v) => setDragValue(v[0])}
        onValueCommit={(v) => {
          engine.seek(v[0]);
          setPosition(v[0]);
          setDragValue(null);
        }}
        max={duration || 1}
        step={0.1}
        disabled={!duration}
      />
      <p className="absolute -right-8 tabular-nums">{convertTime(duration)}</p>
    </div>
  );
});
SeekBar.displayName = "SeekBar";

/* ------------------------------------------------------------------------ */
/* Lyrics overlay: subscribes to position only while visible                 */
/* ------------------------------------------------------------------------ */

const LyricsPanel = ({ engine, lyrics }: { engine: AudioEngine; lyrics: string }) => {
  const lines = useMemo(() => parseLyrics(lyrics), [lyrics]);
  const synced = useMemo(() => isSyncedLyrics(lyrics), [lyrics]);
  const [index, setIndex] = useState(-1);

  useEffect(() => {
    if (!synced) return;
    const update = (p: number) => setIndex(findLyricIndex(lines, p));
    update(engine.position);
    return engine.on("timeupdate", (p) => update(p));
  }, [engine, lines, synced]);

  return (
    <Lyrics
      lyrics={lines}
      currentLyric={index >= 0 ? lines[index] : null}
      onLyricClick={(time) => synced && engine.seek(time)}
      isSyncedLyrics={synced}
    />
  );
};

/* ------------------------------------------------------------------------ */
/* Queue / history panel                                                     */
/* ------------------------------------------------------------------------ */

const ITEM_HEIGHT = 80;

type RowData = {
  songs: Song[];
  onSelect: (index: number) => void;
  onRemove?: (index: number) => void;
};

const QueueRow = ({ index, style, data }: { index: number; style: React.CSSProperties; data: RowData }) => {
  const song = data.songs[index];
  return (
    <div style={style}>
      <li
        className="group flex w-full cursor-pointer items-center gap-4 overflow-hidden rounded-lg p-2 transition-colors hover:bg-black/5 dark:hover:bg-white/5"
        onClick={() => data.onSelect(index)}
      >
        <div className="relative min-h-14 min-w-14 overflow-hidden rounded-lg shadow-lg">
          <Image alt={song.name || "Track"} src={coverUrl(song.album?.cover)} fill className="object-cover" />
        </div>
        <div className="w-4/5 overflow-hidden">
          <p className="truncate text-sm font-medium">{song.name}</p>
          <p className="truncate opacity-50">{song.artist}</p>
        </div>
        {data.onRemove && (
          <button
            className="opacity-0 transition-opacity group-hover:opacity-50 hover:opacity-100!"
            title="Remove from queue"
            onClick={(e) => {
              e.stopPropagation();
              data.onRemove!(index);
            }}
          >
            <IconX size={14} stroke={2} />
          </button>
        )}
      </li>
    </div>
  );
};

const QueuePanel = memo(
  ({
    queue,
    history,
    currentIndex,
    onJump,
    onRemove,
    onPlayFromHistory,
  }: {
    queue: Song[];
    history: Song[];
    currentIndex: number;
    onJump: (queueIndex: number) => void;
    onRemove: (queueIndex: number) => void;
    onPlayFromHistory: (song: Song) => void;
  }) => {
    const upcoming = queue.slice(currentIndex + 1);
    const recent = useMemo(() => [...history].reverse(), [history]);

    const upcomingData: RowData = {
      songs: upcoming,
      onSelect: (i) => onJump(currentIndex + 1 + i),
      onRemove: (i) => onRemove(currentIndex + 1 + i),
    };
    const historyData: RowData = {
      songs: recent,
      onSelect: (i) => onPlayFromHistory(recent[i]),
    };

    return (
      <div className="wora-border pointer-events-auto relative h-full w-full rounded-2xl bg-white/70 backdrop-blur-xl dark:bg-black/70">
        <div className="h-utility pointer-events-auto w-full max-w-3xl px-6 pt-6">
          <Tabs defaultValue="queue" className="pointer-events-auto flex h-full w-full flex-col gap-4 mask-b-from-70%">
            <TabsList className="pointer-events-auto w-full">
              <TabsTrigger value="queue" className="pointer-events-auto w-full cursor-pointer gap-2">
                <IconListTree stroke={2} size={15} /> Queue
              </TabsTrigger>
              <TabsTrigger value="history" className="pointer-events-auto w-full cursor-pointer gap-2">
                <IconClock stroke={2} size={15} /> History
              </TabsTrigger>
            </TabsList>

            {(
              [
                ["queue", upcomingData, "Queue is empty"],
                ["history", historyData, "No playback history"],
              ] as const
            ).map(([value, data, empty]) => (
              <TabsContent key={value} value={value} className="pointer-events-auto min-h-0 flex-1">
                {data.songs.length > 0 ? (
                  <ErrorBoundary>
                    <AutoSizer>
                      {({ height, width }) => (
                        <List
                          height={height}
                          width={width}
                          itemCount={data.songs.length}
                          itemSize={ITEM_HEIGHT}
                          itemData={data}
                          overscanCount={5}
                          className="no-scrollbar pointer-events-auto"
                        >
                          {QueueRow}
                        </List>
                      )}
                    </AutoSizer>
                  </ErrorBoundary>
                ) : (
                  <div className="pointer-events-none flex h-40 items-center justify-center text-sm opacity-50">
                    {empty}
                  </div>
                )}
              </TabsContent>
            ))}
          </Tabs>
        </div>
      </div>
    );
  },
);
QueuePanel.displayName = "QueuePanel";

/* ------------------------------------------------------------------------ */
/* Player                                                                    */
/* ------------------------------------------------------------------------ */

export const Player = () => {
  const [isClient, setIsClient] = useState(false);
  const engine = useMemo(() => (typeof window === "undefined" ? null : new AudioEngine()), []);
  // Silence this engine if the player unmounts (e.g. dev hot reload).
  useEffect(() => () => engine?.stop(), [engine]);
  if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
    (window as any).__woraEngine = engine; // handy for debugging in DevTools
  }

  const [volume, setVolume] = useState(() => readNumber("wora.volume", 0.7));
  const [isMuted, setIsMuted] = useState(() =>
    typeof window !== "undefined" && localStorage.getItem("wora.muted") === "true",
  );
  const [replayGainMode, setReplayGainMode] = useState<ReplayGainMode>(() => readReplayGainMode());
  const [eq] = useEqSettings();
  const [showLyrics, setShowLyrics] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  const [playlists, setPlaylists] = useState<{ id: number; name: string }[]>([]);
  const [lastFm, setLastFm] = useState({ enabled: false, threshold: 50 });
  const [scrobbleState, setScrobbleState] = useState<"idle" | "nowPlaying" | "scrobbled" | "error">("idle");
  const volumeSliderRef = useRef<HTMLDivElement | null>(null);

  const {
    song,
    playId,
    autoplay,
    startAt,
    nextSong,
    previousSong,
    restartSong,
    queue,
    history,
    currentIndex,
    repeat,
    shuffle,
    toggleShuffle,
    toggleRepeat,
    jumpToSong,
    removeFromQueue,
    playNext,
    isPlaying,
    setIsPlaying,
  } = usePlayer();

  const { metadata, lyrics, favourite, setFavourite } = useAudioMetadata(song?.filePath);

  // Latest values for event handlers registered once.
  const live = useRef({ song, nextSong, previousSong, restartSong, isPlaying });
  live.current = { song, nextSong, previousSong, restartSong, isPlaying };

  useEffect(() => setIsClient(true), []);

  /* ----------------------------- settings ---------------------------- */

  useEffect(() => {
    const loadPlaylists = () =>
      window.ipc
        .invoke("getAllPlaylists")
        .then(setPlaylists)
        .catch((err) => console.error("Failed to load playlists:", err));
    loadPlaylists();

    const loadLastFm = () =>
      window.ipc.invoke("getLastFmSettings").then((s) =>
        setLastFm({ enabled: !!(s?.enableLastFm && s?.lastFmConnected), threshold: s?.scrobbleThreshold || 50 }),
      );
    loadLastFm();
    const offLastFm = window.ipc.on("lastFmSettingsChanged", loadLastFm);

    const onStorage = () => setReplayGainMode(readReplayGainMode());
    window.addEventListener("wora:replaygain-changed", onStorage);

    return () => {
      offLastFm();
      window.removeEventListener("wora:replaygain-changed", onStorage);
    };
  }, []);

  /* ----------------------------- engine I/O -------------------------- */

  const gainFor = useCallback((s: Song | null | undefined) => computeGain(s, replayGainMode), [replayGainMode]);

  // Load a track whenever playback (re)starts.
  useEffect(() => {
    if (!engine) return;
    if (!song?.filePath) {
      engine.stop();
      setIsPlaying(false);
      return;
    }
    engine.load(fileUrl(song.filePath), { autoplay, startAt, gain: gainFor(song) });
    if (!autoplay) setIsPlaying(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, playId]);

  // Re-apply gain if the mode changes mid-track.
  useEffect(() => {
    engine?.setGain(gainFor(song));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, replayGainMode]);

  // Preload the track that will play next.
  const nextUp = useMemo(() => {
    if (!song || repeat === "one") return null;
    if (currentIndex + 1 < queue.length) return queue[currentIndex + 1];
    if (repeat === "all" && !shuffle) return queue[0] ?? null;
    return null;
  }, [song, repeat, shuffle, queue, currentIndex]);

  useEffect(() => {
    engine?.preload(nextUp ? fileUrl(nextUp.filePath) : null, gainFor(nextUp));
  }, [engine, nextUp, gainFor]);

  useEffect(() => engine?.setLoop(repeat === "one"), [engine, repeat]);

  useEffect(() => engine?.setEq(eq), [engine, eq]);

  useEffect(() => {
    engine?.setVolume(volume);
    localStorage.setItem("wora.volume", String(volume));
  }, [engine, volume]);

  useEffect(() => {
    engine?.setMuted(isMuted);
    localStorage.setItem("wora.muted", String(isMuted));
  }, [engine, isMuted]);

  // Engine events -> React state.
  useEffect(() => {
    if (!engine) return;
    let consecutiveErrors = 0;
    let lastPos = 0;

    const offs = [
      // Keep Discord's elapsed-time display right after seeks.
      engine.on("timeupdate", (pos) => {
        if (Math.abs(pos - lastPos) > 2 && engine.playing) {
          updateDiscordState(live.current.song, true, pos);
        }
        lastPos = pos;
      }),
      engine.on("play", () => {
        consecutiveErrors = 0;
        setIsPlaying(true);
        updateDiscordState(live.current.song, true, engine.position);
        if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
      }),
      engine.on("pause", () => {
        setIsPlaying(false);
        updateDiscordState(live.current.song, false);
        if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
        savePosition();
      }),
      engine.on("ended", () => {
        live.current.nextSong({ auto: true });
      }),
      engine.on("loaded", (duration) => {
        if ("mediaSession" in navigator && duration) {
          try {
            navigator.mediaSession.setPositionState({ duration, position: Math.min(engine.position, duration), playbackRate: 1 });
          } catch {
            // ignore
          }
        }
      }),
      engine.on("error", (message) => {
        const s = live.current.song;
        setIsPlaying(false);
        toast(<NotificationToast success={false} message={`Can't play "${s?.name ?? "track"}": ${message}`} />);
        consecutiveErrors++;
        // Skip unplayable files, but don't spin through a whole broken queue.
        if (consecutiveErrors < 3) setTimeout(() => live.current.nextSong(), 800);
      }),
    ];

    const savePosition = () => {
      const s = live.current.song;
      if (s) localStorage.setItem(POSITION_KEY, JSON.stringify({ songId: s.id, position: engine.position }));
    };
    const saver = setInterval(() => live.current.isPlaying && savePosition(), 5000);
    window.addEventListener("beforeunload", savePosition);

    return () => {
      offs.forEach((off) => off());
      clearInterval(saver);
      window.removeEventListener("beforeunload", savePosition);
    };
  }, [engine, setIsPlaying]);

  /* ----------------------------- controls ---------------------------- */

  const handlePlayPause = useCallback(() => {
    if (!engine) return;
    if (!engine.hasSource && live.current.song) {
      restartSong();
      return;
    }
    engine.toggle();
  }, [engine, restartSong]);

  // Previous restarts the track if we're more than 3s in (standard behaviour).
  const handlePrevious = useCallback(() => {
    if (engine && engine.position > 3) {
      engine.seek(0);
      return;
    }
    previousSong();
  }, [engine, previousSong]);

  const handleNext = useCallback(() => nextSong(), [nextSong]);

  const handleVolume = useCallback((value: number[]) => {
    const v = Math.min(1, Math.max(0, value[0]));
    setVolume(v);
    setIsMuted(v === 0);
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((m) => {
      if (m && volume === 0) setVolume(0.5);
      return !m;
    });
  }, [volume]);

  const nudgeVolume = useCallback((delta: number) => {
    setVolume((v) => Math.min(1, Math.max(0, Math.round((v + delta) * 100) / 100)));
    setIsMuted(false);
  }, []);

  const toggleFavourite = useCallback(async () => {
    const s = live.current.song;
    if (!s?.id) return;
    try {
      const nowFavourite = await window.ipc.invoke("addToFavourites", s.id);
      setFavourite(!!nowFavourite);
    } catch {
      toast(<NotificationToast success={false} message="Couldn't update Favourites" />);
    }
  }, [setFavourite]);

  const addSongToPlaylist = useCallback((playlistId: number, songId: number) => {
    window.ipc
      .invoke("addSongToPlaylist", { playlistId, songId })
      .then((added) =>
        toast(
          <NotificationToast
            success={added === true}
            message={added === true ? "Song added to playlist" : "Song already exists in playlist"}
          />,
        ),
      )
      .catch(() => toast(<NotificationToast success={false} message="Failed to add song to playlist" />));
  }, []);

  const playFromHistory = useCallback(
    (s: Song) => {
      const idx = queue.findIndex((q, i) => q.id === s.id && i !== currentIndex);
      if (idx >= 0) jumpToSong(idx);
      else {
        playNext(s);
        nextSong();
      }
    },
    [queue, currentIndex, jumpToSong, playNext, nextSong],
  );

  /* ---------------------------- keyboard ----------------------------- */

  useEffect(() => {
    const isMac = navigator.platform.includes("Mac");
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (
        target &&
        (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)
      ) {
        return;
      }
      const mod = isMac ? event.metaKey : event.ctrlKey;

      if (event.code === "Space") {
        // Let focused buttons handle Space themselves.
        if (target?.tagName === "BUTTON" || target?.getAttribute("role") === "slider") return;
        event.preventDefault();
        handlePlayPause();
      } else if (mod && event.code === "ArrowRight") {
        event.preventDefault();
        handleNext();
      } else if (mod && event.code === "ArrowLeft") {
        event.preventDefault();
        handlePrevious();
      } else if (mod && event.code === "ArrowUp") {
        event.preventDefault();
        nudgeVolume(0.05);
      } else if (mod && event.code === "ArrowDown") {
        event.preventDefault();
        nudgeVolume(-0.05);
      } else if (!mod && !event.altKey && event.code === "ArrowRight" && engine?.hasSource) {
        if (target?.getAttribute("role") === "slider") return;
        engine.seek(engine.position + 5);
      } else if (!mod && !event.altKey && event.code === "ArrowLeft" && engine?.hasSource) {
        if (target?.getAttribute("role") === "slider") return;
        engine.seek(engine.position - 5);
      } else if (event.altKey && event.shiftKey && event.code === "KeyB") {
        toggleFavourite();
      } else if (((event.altKey && isMac) || (event.ctrlKey && !isMac)) && event.code === "KeyS") {
        event.preventDefault();
        toggleShuffle();
      } else if (((event.altKey && isMac) || (event.ctrlKey && !isMac)) && event.code === "KeyR") {
        event.preventDefault();
        toggleRepeat();
      } else if (event.code === "KeyM" && !mod && !event.altKey) {
        toggleMute();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [engine, handlePlayPause, handleNext, handlePrevious, nudgeVolume, toggleFavourite, toggleShuffle, toggleRepeat, toggleMute]);

  // Volume slider: mouse wheel support.
  useEffect(() => {
    const el = volumeSliderRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      nudgeVolume(e.deltaY > 0 ? -0.05 : 0.05);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [nudgeVolume, isClient]);

  /* -------------------------- media session -------------------------- */

  useEffect(() => {
    if (!("mediaSession" in navigator) || !engine) return;
    const ms = navigator.mediaSession;
    ms.setActionHandler("play", () => engine.play());
    ms.setActionHandler("pause", () => engine.pause());
    ms.setActionHandler("previoustrack", () => handlePrevious());
    ms.setActionHandler("nexttrack", () => live.current.nextSong());
    ms.setActionHandler("seekbackward", (d) => engine.seek(engine.position - (d.seekOffset || 10)));
    ms.setActionHandler("seekforward", (d) => engine.seek(engine.position + (d.seekOffset || 10)));
    ms.setActionHandler("seekto", (d) => d.seekTime != null && engine.seek(d.seekTime));

    const offTray = window.ipc.on("media-control", (command) => {
      if (command === "play-pause") handlePlayPause();
      else if (command === "previous") handlePrevious();
      else if (command === "next") live.current.nextSong();
    });
    return () => offTray();
  }, [engine, handlePlayPause, handlePrevious]);

  useEffect(() => {
    if (!("mediaSession" in navigator) || !song) return;
    let cancelled = false;

    const setMeta = (artwork?: string) => {
      if (cancelled) return;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.name || "Unknown Title",
        artist: song.artist || "Unknown Artist",
        album: song.album?.name || "Unknown Album",
        artwork: artwork ? [{ src: artwork }] : [],
      });
    };
    setMeta();

    // The OS can't fetch wora:// URLs, so hand it a data URL.
    fetch(coverUrl(song.album?.cover))
      .then((r) => r.blob())
      .then(
        (blob) =>
          new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result as string);
            reader.readAsDataURL(blob);
          }),
      )
      .then(setMeta)
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [song]);

  /* ----------------------------- Last.fm ----------------------------- */

  // Scrobble rules (Last.fm spec): track longer than 30s, played for at least
  // half its length or 4 minutes, whichever comes first. We count actual
  // listening time, so seeking ahead doesn't trigger a scrobble.
  useEffect(() => {
    setScrobbleState("idle");
    if (!engine || !song || !lastFm.enabled) return;

    const current = song;
    let listened = 0;
    let lastPos: number | null = null;
    let startedAt: number | null = null;
    let done = false;
    let announced = false;

    const duration = current.duration || 0;
    const target = Math.min(duration * (lastFm.threshold / 100), 240);

    const offPlay = engine.on("play", () => {
      if (startedAt == null) startedAt = Math.floor(Date.now() / 1000);
      if (!announced) {
        announced = true;
        updateNowPlaying(current).then((ok) => ok && !done && setScrobbleState("nowPlaying"));
      }
    });
    if (engine.playing && startedAt == null) {
      startedAt = Math.floor(Date.now() / 1000);
      announced = true;
      updateNowPlaying(current).then((ok) => ok && !done && setScrobbleState("nowPlaying"));
    }

    const offTime = engine.on("timeupdate", (pos) => {
      if (lastPos != null) {
        const delta = pos - lastPos;
        if (delta > 0 && delta < 2) listened += delta;
      }
      lastPos = pos;

      if (!done && duration > 30 && listened >= target) {
        done = true;
        scrobbleTrack(current, startedAt ?? Math.floor(Date.now() / 1000)).then((ok) =>
          setScrobbleState(ok ? "scrobbled" : "error"),
        );
      }
    });

    return () => {
      offPlay();
      offTime();
    };
  }, [engine, playId, song, lastFm.enabled, lastFm.threshold]);

  /* ------------------------------ render ----------------------------- */

  const quality = song ? formatQuality(song) : null;
  const format = metadata?.format;
  const formatLine = format?.lossless
    ? `Lossless [${format.bitsPerSample ?? "?"}/${((format.sampleRate || 0) / 1000).toFixed(1)}kHz]`
    : format
      ? `Lossy${format.bitrate ? ` [${Math.round(format.bitrate / 1000)} kbps]` : ""}`
      : quality || "Unknown";

  if (!isClient || !engine) {
    return (
      <div className="wora-border h-28 w-full overflow-hidden rounded-2xl p-6">
        <div className="relative flex h-full w-full items-center" />
      </div>
    );
  }

  return (
    <div>
      <div className="absolute top-0 right-0 w-full">
        {showLyrics && lyrics && <LyricsPanel engine={engine} lyrics={lyrics} />}
      </div>

      <div className="!absolute top-0 right-0 w-96">
        {showQueue && (
          <QueuePanel
            queue={queue}
            history={history}
            currentIndex={currentIndex}
            onJump={jumpToSong}
            onRemove={removeFromQueue}
            onPlayFromHistory={playFromHistory}
          />
        )}
      </div>

      <div className="wora-border h-28 w-full overflow-hidden rounded-2xl p-6">
        <div className="relative flex h-full w-full items-center">
          <TooltipProvider>
            <div className="absolute left-0 flex w-1/4 items-center justify-start gap-4 overflow-hidden">
              {song ? (
                <ContextMenu>
                  <ContextMenuTrigger>
                    <Link href={song.album?.id ? `/albums/${song.album.id}` : "#"}>
                      <div className="relative min-h-17 min-w-17 overflow-hidden rounded-lg shadow-lg transition">
                        <Image
                          alt="Album Cover"
                          src={coverUrl(song.album?.cover)}
                          fill
                          priority
                          className="object-cover object-center"
                        />
                      </div>
                    </Link>
                  </ContextMenuTrigger>
                  <ContextMenuContent className="w-64">
                    {song.album?.id && (
                      <Link href={`/albums/${song.album.id}`}>
                        <ContextMenuItem className="flex items-center gap-2">
                          <IconVinyl stroke={2} size={14} />
                          Go to Album
                        </ContextMenuItem>
                      </Link>
                    )}
                    <ContextMenuSub>
                      <ContextMenuSubTrigger className="flex items-center gap-2">
                        <IconPlus stroke={2} size={14} />
                        Add to Playlist
                      </ContextMenuSubTrigger>
                      <ContextMenuSubContent className="w-52">
                        {playlists.map((playlist) => (
                          <ContextMenuItem key={playlist.id} onClick={() => addSongToPlaylist(playlist.id, song.id)}>
                            <p className="w-full truncate">{playlist.name}</p>
                          </ContextMenuItem>
                        ))}
                      </ContextMenuSubContent>
                    </ContextMenuSub>
                  </ContextMenuContent>
                </ContextMenu>
              ) : (
                <div className="relative min-h-17 min-w-17 overflow-hidden rounded-lg shadow-lg">
                  <Image alt="Album Cover" src="/coverArt.png" fill priority className="object-cover" />
                </div>
              )}

              <div className="w-full overflow-hidden">
                <p className="truncate text-sm font-medium">{song ? song.name : "Echoes of Emptiness"}</p>
                <Link href={song ? `/artists/${encodeURIComponent(song.artist)}` : "#"}>
                  <p className="cursor-pointer truncate opacity-50 hover:underline hover:opacity-80">
                    {song ? song.artist : "The Void Ensemble"}
                  </p>
                </Link>
              </div>
            </div>

            <div className="absolute right-0 left-0 mx-auto flex h-full w-2/4 flex-col items-center justify-between gap-4">
              <div className="flex h-full w-full items-center justify-center gap-8">
                {(format?.lossless || song?.lossless) && (
                  <div className="flex">
                    <Tooltip delayDuration={0}>
                      <TooltipTrigger>
                        <IconRipple stroke={2} className="w-3.5 cursor-pointer" />
                      </TooltipTrigger>
                      <TooltipContent side="left" sideOffset={25}>
                        {format?.lossless
                          ? `Lossless [${format.bitsPerSample ?? "?"}/${((format.sampleRate || 0) / 1000).toFixed(1)}kHz]`
                          : `Lossless${quality ? ` [${quality}]` : ""}`}
                      </TooltipContent>
                    </Tooltip>
                  </div>
                )}

                <Button variant="ghost" onClick={toggleShuffle} className="relative opacity-100!" title="Shuffle">
                  {!shuffle ? (
                    <IconArrowsShuffle2 stroke={2} size={16} className="wora-transition opacity-30! hover:opacity-100!" />
                  ) : (
                    <div>
                      <IconArrowsShuffle2 stroke={2} size={16} />
                      <div className="absolute -top-2 right-0 left-0 mx-auto h-[1.5px] w-2/3 rounded-full bg-black dark:bg-white" />
                    </div>
                  )}
                </Button>

                <Button variant="ghost" onClick={handlePrevious} title="Previous">
                  <IconPlayerSkipBack stroke={2} className="fill-black dark:fill-white" size={15} />
                </Button>

                <Button variant="ghost" onClick={handlePlayPause} disabled={!song} title={isPlaying ? "Pause" : "Play"}>
                  {!isPlaying ? (
                    <IconPlayerPlay stroke={2} className="h-6 w-6 fill-black dark:fill-white" />
                  ) : (
                    <IconPlayerPause stroke={2} className="h-6 w-6 fill-black dark:fill-white" />
                  )}
                </Button>

                <Button variant="ghost" onClick={handleNext} title="Next">
                  <IconPlayerSkipForward stroke={2} className="h-4 w-4 fill-black dark:fill-white" />
                </Button>

                <Button
                  variant="ghost"
                  onClick={toggleRepeat}
                  className="relative opacity-100!"
                  title={repeat === "off" ? "Repeat: off" : repeat === "all" ? "Repeat: all" : "Repeat: one"}
                >
                  {repeat === "off" ? (
                    <IconRepeat stroke={2} size={15} className="wora-transition opacity-30! hover:opacity-100!" />
                  ) : (
                    <div>
                      {repeat === "one" ? <IconRepeatOnce stroke={2} size={15} /> : <IconRepeat stroke={2} size={15} />}
                      <div className="absolute -top-2 right-0 left-0 mx-auto h-[1.5px] w-2/3 rounded-full bg-black dark:bg-white" />
                    </div>
                  )}
                </Button>

                {lastFm.enabled && (
                  <div className="absolute left-28">
                    <Tooltip delayDuration={0}>
                      <TooltipTrigger>
                        <IconBrandLastfm
                          stroke={2}
                          size={14}
                          className={`w-3.5 text-red-500 ${
                            scrobbleState === "scrobbled"
                              ? ""
                              : scrobbleState === "nowPlaying"
                                ? "animate-pulse"
                                : "opacity-30"
                          }`}
                        />
                      </TooltipTrigger>
                      <TooltipContent side="left" sideOffset={25}>
                        {scrobbleState === "error" ? (
                          <p className="text-red-500">Scrobble failed (will retry)</p>
                        ) : scrobbleState === "scrobbled" ? (
                          <p>Scrobbled to Last.fm</p>
                        ) : (
                          <p>
                            {scrobbleState === "nowPlaying" ? "Now playing on Last.fm. " : ""}
                            Scrobbles after {lastFm.threshold}% (max 4 min)
                          </p>
                        )}
                      </TooltipContent>
                    </Tooltip>
                  </div>
                )}

                <div className="flex">
                  <Tooltip delayDuration={0}>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        className="flex items-center justify-center opacity-100!"
                        onClick={toggleFavourite}
                        disabled={!song}
                      >
                        <IconHeart stroke={2} className={`w-3.5 text-red-500 ${favourite ? "fill-red-500" : "fill-none"}`} />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="right" sideOffset={25}>
                      <p>{!favourite ? "Add to Favorites" : "Remove from Favorites"}</p>
                    </TooltipContent>
                  </Tooltip>
                </div>
              </div>

              <SeekBar engine={engine} songId={song?.id} />
            </div>

            <div className="absolute right-0 flex w-1/4 items-center justify-end gap-10">
              <div className="flex items-center gap-4">
                <Button variant="ghost" onClick={toggleMute} className="opacity-100!" title={isMuted ? "Unmute" : "Mute"}>
                  {!isMuted ? (
                    <IconVolume stroke={2} size={17.5} className="wora-transition opacity-30! hover:opacity-100!" />
                  ) : (
                    <IconVolumeOff stroke={2} size={17.5} className="wora-transition opacity-30! hover:opacity-100!" />
                  )}
                </Button>
                <Slider
                  ref={volumeSliderRef}
                  onValueChange={handleVolume}
                  value={[isMuted ? 0 : volume]}
                  max={1}
                  step={0.01}
                  className="w-24"
                />
              </div>

              <div className="flex items-center gap-4">
                {lyrics ? (
                  <Button variant="ghost" onClick={() => setShowLyrics((v) => !v)} title="Lyrics">
                    <IconMessage stroke={2} size={15} />
                  </Button>
                ) : (
                  <IconMessage className="cursor-not-allowed opacity-20" stroke={2} size={15} />
                )}

                <Dialog>
                  <DialogTrigger
                    className={song ? "cursor-pointer opacity-30 duration-500 hover:opacity-100" : "cursor-not-allowed opacity-20"}
                    disabled={!song}
                  >
                    <IconInfoCircle stroke={2} size={15} />
                  </DialogTrigger>

                  {song && (
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Track Information</DialogTitle>
                        <DialogDescription>Details for your currently playing song</DialogDescription>
                      </DialogHeader>

                      <div className="flex gap-4 overflow-hidden text-xs">
                        <div className="h-full">
                          <div className="relative h-36 w-36 overflow-hidden rounded-xl">
                            <Image alt={song.name || "Album"} src={coverUrl(song.album?.cover)} fill className="object-cover" />
                          </div>
                        </div>

                        <div className="flex h-full w-full flex-col gap-0.5 overflow-hidden">
                          <p className="mb-4 truncate">
                            → {metadata?.common?.title || song.name} [{format?.codec || song.codec || "Unknown"}]
                          </p>
                          {(
                            [
                              ["Artist", metadata?.common?.artist || song.artist],
                              ["Album", metadata?.common?.album || song.album?.name],
                              ["Album artist", metadata?.common?.albumArtist || song.album?.artist],
                              [
                                "Track",
                                song.trackNumber
                                  ? `${song.discNumber ? `${song.discNumber}-` : ""}${song.trackNumber}`
                                  : null,
                              ],
                              ["Year", metadata?.common?.year || song.album?.year],
                              ["Genre", metadata?.common?.genres?.[0] || song.genre],
                              ["Codec", format?.codec || song.codec],
                              ["Quality", formatLine],
                              ["Duration", convertTime(format?.duration || song.duration)],
                              [
                                "ReplayGain",
                                song.replayGainTrack != null
                                  ? `track ${song.replayGainTrack.toFixed(2)} dB${
                                      song.replayGainAlbum != null ? `, album ${song.replayGainAlbum.toFixed(2)} dB` : ""
                                    } (${replayGainMode === "off" ? "not applied" : `applying ${replayGainMode}`})`
                                  : null,
                              ],
                              ["Equalizer", eq.enabled ? `${eq.preset ?? "Custom"} (${eq.bands.length} bands)` : null],
                              [
                                "Last.fm",
                                lastFm.enabled
                                  ? scrobbleState === "scrobbled"
                                    ? "Scrobbled"
                                    : scrobbleState === "error"
                                      ? "Scrobble failed (queued for retry)"
                                      : `Will scrobble at ${lastFm.threshold}% (max 4 min)`
                                  : null,
                              ],
                            ] as const
                          )
                            .filter(([, v]) => v)
                            .map(([label, value]) => (
                              <p key={label} className="truncate">
                                <span className="opacity-50">{label}:</span> {String(value)}
                              </p>
                            ))}
                          <p className="truncate opacity-50" title={song.filePath}>
                            {song.filePath}
                          </p>
                        </div>
                      </div>
                    </DialogContent>
                  )}
                </Dialog>

                <Button
                  variant="ghost"
                  onClick={openEqualizer}
                  title={eq.enabled ? `Equalizer: ${eq.preset ?? "Custom"}` : "Equalizer (off)"}
                  className={eq.enabled ? "opacity-100!" : undefined}
                >
                  <IconAdjustmentsHorizontal stroke={2} size={15} />
                </Button>
                <EqualizerDialog />

                <Button variant="ghost" onClick={() => setShowQueue((v) => !v)} title="Queue">
                  <IconList stroke={2} size={15} />
                </Button>
              </div>
            </div>
          </TooltipProvider>
        </div>
      </div>
    </div>
  );
};

export default Player;
