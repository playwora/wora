import { shuffleArray } from "@/lib/helpers";
import React, {
  createContext,
  useState,
  useContext,
  ReactNode,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";

export interface Song {
  id: number;
  name: string;
  artist: string;
  duration: number;
  filePath: string;
  trackNumber?: number | null;
  discNumber?: number | null;
  genre?: string | null;
  codec?: string | null;
  sampleRate?: number | null;
  bitDepth?: number | null;
  bitrate?: number | null;
  lossless?: boolean | null;
  replayGainTrack?: number | null;
  replayGainTrackPeak?: number | null;
  replayGainAlbum?: number | null;
  replayGainAlbumPeak?: number | null;
  album: {
    id: number;
    name: string;
    artist: string;
    cover: string | null;
    year?: number | null;
  };
}

export type RepeatMode = "off" | "all" | "one";

interface PlayerState {
  song: Song | null;
  queue: Song[]; // play order (shuffled when shuffle is on)
  originalQueue: Song[]; // order the queue was created in
  history: Song[]; // recently played, oldest first
  currentIndex: number;
  repeat: RepeatMode;
  shuffle: boolean;
  isPlaying: boolean;
  /** Increments every time playback of `song` should (re)start. */
  playId: number;
  /** False when restoring a saved session: load the track but don't play. */
  autoplay: boolean;
  /** Position (seconds) to resume from when the track loads. */
  startAt: number;
}

interface PlayerContextType extends PlayerState {
  setSong: (song: Song) => void;
  setQueueAndPlay: (songs: Song[], startIndex?: number, shuffle?: boolean) => void;
  /** `auto` = called because the current track ended. */
  nextSong: (options?: { auto?: boolean }) => void;
  previousSong: () => void;
  restartSong: () => void;
  toggleRepeat: () => void;
  toggleShuffle: () => void;
  playNext: (song: Song) => void;
  addToQueue: (song: Song) => void;
  removeFromQueue: (index: number) => void;
  jumpToSong: (songIndex: number) => void;
  setIsPlaying: (isPlaying: boolean) => void;
}

const HISTORY_LIMIT = 200;
const SESSION_KEY = "wora.session";
export const POSITION_KEY = "wora.position";

const initialPlayerState: PlayerState = {
  song: null,
  queue: [],
  originalQueue: [],
  history: [],
  currentIndex: -1,
  repeat: "off",
  shuffle: false,
  isPlaying: false,
  playId: 0,
  autoplay: true,
  startAt: 0,
};

const storage = {
  get(key: string): string | null {
    if (typeof window === "undefined") return null;
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(key, value);
    } catch {
      // quota exceeded etc. - persistence is best effort
    }
  },
};

const parseRepeat = (raw: string | null): RepeatMode => {
  if (raw === '"all"' || raw === '"one"' || raw === '"off"') return JSON.parse(raw);
  if (raw === "true") return "one"; // legacy boolean = repeat current song
  return "off";
};

const normalizeSong = (song: Song): Song => ({
  ...song,
  album: {
    id: song.album?.id ?? null,
    name: song.album?.name || "Unknown Album",
    artist: song.album?.artist || "Unknown Artist",
    cover: song.album?.cover || null,
    year: song.album?.year ?? null,
  },
});

const pushHistory = (history: Song[], song: Song | null) =>
  song ? [...history, song].slice(-HISTORY_LIMIT) : history;

const PlayerContext = createContext<PlayerContextType | undefined>(undefined);

export const PlayerProvider = ({ children }: { children: ReactNode }) => {
  const [state, setState] = useState<PlayerState>(() => ({
    ...initialPlayerState,
    repeat: parseRepeat(storage.get("repeat")),
    shuffle: storage.get("shuffle") === "true",
  }));
  const restored = useRef(false);

  /* -------------------------- persistence -------------------------- */

  useEffect(() => {
    storage.set("repeat", JSON.stringify(state.repeat));
    storage.set("shuffle", JSON.stringify(state.shuffle));
  }, [state.repeat, state.shuffle]);

  // Save the queue (as song ids) so the next launch resumes where we left off.
  useEffect(() => {
    if (!restored.current) return;
    const t = setTimeout(() => {
      storage.set(
        SESSION_KEY,
        JSON.stringify({
          queue: state.queue.map((s) => s.id),
          originalQueue: state.originalQueue.map((s) => s.id),
          currentIndex: state.currentIndex,
          songId: state.song?.id ?? null,
        }),
      );
    }, 500);
    return () => clearTimeout(t);
  }, [state.queue, state.originalQueue, state.currentIndex, state.song]);

  // Restore the previous session once on startup.
  useEffect(() => {
    const raw = storage.get(SESSION_KEY);
    const finish = () => {
      restored.current = true;
    };
    if (!raw || typeof window === "undefined" || !window.ipc) return finish();

    let saved: { queue: number[]; originalQueue: number[]; currentIndex: number; songId: number };
    try {
      saved = JSON.parse(raw);
    } catch {
      return finish();
    }
    if (!saved?.queue?.length) return finish();

    const ids = Array.from(new Set([...saved.queue, ...(saved.originalQueue || [])]));
    window.ipc
      .invoke("getSongsByIds", ids)
      .then((rows: Song[]) => {
        const byId = new Map(rows.map((r) => [r.id, normalizeSong(r)]));
        const queue = saved.queue.map((id) => byId.get(id)).filter(Boolean) as Song[];
        const originalQueue = (saved.originalQueue || saved.queue)
          .map((id) => byId.get(id))
          .filter(Boolean) as Song[];
        if (!queue.length) return;

        let index = queue.findIndex((s) => s.id === saved.songId);
        if (index < 0) index = Math.min(Math.max(saved.currentIndex, 0), queue.length - 1);

        let startAt = 0;
        try {
          const pos = JSON.parse(storage.get(POSITION_KEY) || "null");
          if (pos?.songId === queue[index].id) startAt = pos.position || 0;
        } catch {
          // ignore
        }

        setState((prev) =>
          prev.song
            ? prev // user already started something
            : {
                ...prev,
                queue,
                originalQueue,
                currentIndex: index,
                song: queue[index],
                playId: prev.playId + 1,
                autoplay: false,
                startAt,
              },
        );
      })
      .catch((err) => console.error("Failed to restore session:", err))
      .finally(finish);
  }, []);

  /* ---------------------------- actions ---------------------------- */

  const setQueueAndPlay = useCallback(
    (songs: Song[], startIndex: number = 0, shuffle?: boolean) => {
      if (!songs?.length) return;
      const normalized = songs.map(normalizeSong);
      const start = Math.min(Math.max(startIndex, 0), normalized.length - 1);

      setState((prev) => {
        const useShuffle = shuffle ?? prev.shuffle;
        let queue = normalized;
        let index = start;

        if (useShuffle) {
          // When a specific track was picked, play it first and shuffle the
          // rest. A "Shuffle" button (start 0, shuffle true) shuffles all.
          const picked = shuffle === true && startIndex === 0 ? null : normalized[start];
          const rest = picked ? normalized.filter((_, i) => i !== start) : normalized;
          queue = picked ? [picked, ...shuffleArray(rest)] : shuffleArray(rest);
          index = 0;
        }

        return {
          ...prev,
          queue,
          originalQueue: normalized,
          currentIndex: index,
          song: queue[index],
          history: pushHistory(prev.history, prev.song),
          shuffle: useShuffle,
          playId: prev.playId + 1,
          autoplay: true,
          startAt: 0,
        };
      });
    },
    [],
  );

  const goTo = (prev: PlayerState, index: number): PlayerState => ({
    ...prev,
    currentIndex: index,
    song: prev.queue[index],
    history: pushHistory(prev.history, prev.song),
    playId: prev.playId + 1,
    autoplay: true,
    startAt: 0,
  });

  const nextSong = useCallback((options?: { auto?: boolean }) => {
    setState((prev) => {
      if (!prev.queue.length) return prev;

      // Repeat-one only applies to natural track ends; Next always skips.
      if (options?.auto && prev.repeat === "one") {
        return { ...prev, playId: prev.playId + 1, autoplay: true, startAt: 0 };
      }

      const next = prev.currentIndex + 1;
      if (next < prev.queue.length) return goTo(prev, next);

      if (prev.repeat === "all") {
        if (prev.shuffle && prev.queue.length > 1) {
          const queue = shuffleArray(prev.originalQueue);
          return goTo({ ...prev, queue }, 0);
        }
        return goTo(prev, 0);
      }

      // End of queue: stop.
      return { ...prev, isPlaying: false };
    });
  }, []);

  const previousSong = useCallback(() => {
    setState((prev) => {
      if (!prev.queue.length) return prev;
      const back = prev.currentIndex - 1;
      if (back >= 0) return goTo(prev, back);
      if (prev.repeat === "all") return goTo(prev, prev.queue.length - 1);
      // Already at the start: restart the current track.
      return { ...prev, playId: prev.playId + 1, autoplay: true, startAt: 0 };
    });
  }, []);

  const restartSong = useCallback(() => {
    setState((prev) =>
      prev.song ? { ...prev, playId: prev.playId + 1, autoplay: true, startAt: 0 } : prev,
    );
  }, []);

  const toggleRepeat = useCallback(() => {
    setState((prev) => ({
      ...prev,
      repeat: prev.repeat === "off" ? "all" : prev.repeat === "all" ? "one" : "off",
    }));
  }, []);

  const toggleShuffle = useCallback(() => {
    setState((prev) => {
      const shuffle = !prev.shuffle;
      if (!prev.song || !prev.queue.length) return { ...prev, shuffle };

      if (shuffle) {
        // Keep what has already played in place; shuffle what's still to come.
        const played = prev.queue.slice(0, prev.currentIndex + 1);
        const upcoming = prev.queue.slice(prev.currentIndex + 1);
        return { ...prev, shuffle, queue: [...played, ...shuffleArray(upcoming)] };
      }

      const index = prev.originalQueue.findIndex((s) => s.id === prev.song!.id);
      return {
        ...prev,
        shuffle,
        queue: prev.originalQueue,
        currentIndex: index >= 0 ? index : 0,
      };
    });
  }, []);

  const playNext = useCallback((song: Song) => {
    const s = normalizeSong(song);
    setState((prev) => {
      if (!prev.song) {
        return {
          ...prev,
          queue: [s],
          originalQueue: [s],
          currentIndex: 0,
          song: s,
          playId: prev.playId + 1,
          autoplay: true,
          startAt: 0,
        };
      }
      const insertAt = prev.currentIndex + 1;
      const queue = [...prev.queue.slice(0, insertAt), s, ...prev.queue.slice(insertAt)];
      const origCurrent = prev.originalQueue.findIndex((x) => x.id === prev.song!.id);
      const origInsert = origCurrent >= 0 ? origCurrent + 1 : prev.originalQueue.length;
      const originalQueue = [
        ...prev.originalQueue.slice(0, origInsert),
        s,
        ...prev.originalQueue.slice(origInsert),
      ];
      return { ...prev, queue, originalQueue };
    });
  }, []);

  const addToQueue = useCallback((song: Song) => {
    const s = normalizeSong(song);
    setState((prev) => {
      if (!prev.song) {
        return {
          ...prev,
          queue: [s],
          originalQueue: [s],
          currentIndex: 0,
          song: s,
          playId: prev.playId + 1,
          autoplay: true,
          startAt: 0,
        };
      }
      return {
        ...prev,
        queue: [...prev.queue, s],
        originalQueue: [...prev.originalQueue, s],
      };
    });
  }, []);

  const removeFromQueue = useCallback((index: number) => {
    setState((prev) => {
      if (index <= prev.currentIndex || index >= prev.queue.length) return prev;
      const removed = prev.queue[index];
      const queue = prev.queue.filter((_, i) => i !== index);
      const origIdx = prev.originalQueue.findIndex((s) => s.id === removed.id);
      const originalQueue =
        origIdx >= 0 ? prev.originalQueue.filter((_, i) => i !== origIdx) : prev.originalQueue;
      return { ...prev, queue, originalQueue };
    });
  }, []);

  const jumpToSong = useCallback((songIndex: number) => {
    setState((prev) => {
      if (songIndex < 0 || songIndex >= prev.queue.length) return prev;
      return goTo(prev, songIndex);
    });
  }, []);

  const setSong = useCallback((song: Song) => {
    setQueueAndPlay([song], 0, false);
  }, [setQueueAndPlay]);

  const setIsPlaying = useCallback((isPlaying: boolean) => {
    setState((prev) => (prev.isPlaying === isPlaying ? prev : { ...prev, isPlaying }));
  }, []);

  const contextValue = useMemo<PlayerContextType>(
    () => ({
      ...state,
      setSong,
      setQueueAndPlay,
      nextSong,
      previousSong,
      restartSong,
      toggleRepeat,
      toggleShuffle,
      playNext,
      addToQueue,
      removeFromQueue,
      jumpToSong,
      setIsPlaying,
    }),
    [
      state,
      setSong,
      setQueueAndPlay,
      nextSong,
      previousSong,
      restartSong,
      toggleRepeat,
      toggleShuffle,
      playNext,
      addToQueue,
      removeFromQueue,
      jumpToSong,
      setIsPlaying,
    ],
  );

  return <PlayerContext.Provider value={contextValue}>{children}</PlayerContext.Provider>;
};

export const usePlayer = (): PlayerContextType => {
  const context = useContext(PlayerContext);
  if (!context) {
    throw new Error("usePlayer must be used within a PlayerProvider");
  }
  return context;
};
