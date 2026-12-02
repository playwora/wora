/*
 * Small playback engine around two <audio> elements.
 *
 * The standby element preloads the next track; when the current one ends the
 * standby is started immediately (before React re-renders), which removes
 * the load gap between tracks. This is "near-gapless": HTMLAudio can't
 * guarantee sample-accurate joins, but the audible gap drops to a few ms.
 *
 * The equalizer runs on Web Audio. The graph is only created the first time
 * the EQ is switched on; until then audio goes straight from the elements to
 * the output, exactly as before. Once it exists:
 *
 *   element A -> gain A ─┐
 *                        ├─> preamp -> band filters... -> output
 *   element B -> gain B ─┘
 *
 * and volume / ReplayGain move from element.volume to the per-element gains.
 */

import { bandNodeKey, createBandNode, setBiquad, type EqSettings, type FilterNode } from "./equalizer";

export type ReplayGainMode = "off" | "track" | "album";

export type GainInfo = {
  replayGainTrack?: number | null;
  replayGainTrackPeak?: number | null;
  replayGainAlbum?: number | null;
  replayGainAlbumPeak?: number | null;
};

type Events = {
  play: () => void;
  pause: () => void;
  ended: (autoAdvanced: boolean) => void;
  timeupdate: (position: number, duration: number) => void;
  loaded: (duration: number) => void;
  error: (message: string) => void;
};

type Listener<K extends keyof Events> = Events[K];

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export const computeGain = (info: GainInfo | null | undefined, mode: ReplayGainMode, preampDb = 0) => {
  if (!info || mode === "off") return 1;
  const db =
    mode === "album"
      ? info.replayGainAlbum ?? info.replayGainTrack
      : info.replayGainTrack ?? info.replayGainAlbum;
  if (db == null || !Number.isFinite(db)) return 1;

  const peak =
    mode === "album"
      ? info.replayGainAlbumPeak ?? info.replayGainTrackPeak
      : info.replayGainTrackPeak ?? info.replayGainAlbumPeak;

  let factor = Math.pow(10, (db + preampDb) / 20);
  // Never amplify past the point where the track's peak would clip.
  if (peak && peak > 0) factor = Math.min(factor, 1 / peak);
  return factor;
};

export class AudioEngine {
  private current: HTMLAudioElement;
  private standby: HTMLAudioElement;
  private standbySrc: string | null = null;
  private standbyGain = 1;
  private listeners: { [K in keyof Events]: Set<Listener<K>> } = {
    play: new Set(),
    pause: new Set(),
    ended: new Set(),
    timeupdate: new Set(),
    loaded: new Set(),
    error: new Set(),
  };
  private volume = 0.5;
  private muted = false;
  private gain = 1;
  private loop = false;
  private pendingSeek: number | null = null;
  private autoAdvancedSrc: string | null = null;
  private loadToken = 0;

  private ctx: AudioContext | null = null;
  private elementGains = new Map<HTMLAudioElement, GainNode>();
  private preamp: GainNode | null = null;
  private bandNodes: { key: string; node: FilterNode }[] = [];
  private eq: EqSettings | null = null;

  constructor() {
    this.current = this.createElement();
    this.standby = this.createElement();
  }

  private createElement() {
    const el = new Audio();
    el.preload = "auto";
    // Lets Web Audio read the samples (wora:// sends CORS headers).
    el.crossOrigin = "anonymous";

    el.addEventListener("play", () => el === this.current && this.emit("play"));
    el.addEventListener("pause", () => el === this.current && !el.ended && this.emit("pause"));
    el.addEventListener("timeupdate", () => {
      if (el === this.current) this.emit("timeupdate", el.currentTime, this.duration);
    });
    el.addEventListener("loadedmetadata", () => {
      if (el !== this.current) return;
      if (this.pendingSeek != null) {
        try {
          el.currentTime = Math.min(this.pendingSeek, Math.max(0, el.duration - 1));
        } catch {
          // ignore
        }
        this.pendingSeek = null;
      }
      this.emit("loaded", this.duration);
    });
    el.addEventListener("ended", () => {
      if (el !== this.current) return;
      const advanced = this.advanceToStandby();
      this.emit("ended", advanced);
    });
    el.addEventListener("error", () => {
      if (el !== this.current || !el.getAttribute("src")) return;
      const code = el.error?.code;
      const message =
        code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
          ? "Format not supported or file missing"
          : code === MediaError.MEDIA_ERR_DECODE
            ? "Could not decode file"
            : "Could not load file";
      this.emit("error", message);
    });
    return el;
  }

  on<K extends keyof Events>(event: K, fn: Listener<K>): () => void {
    this.listeners[event].add(fn as any);
    return () => {
      this.listeners[event].delete(fn as any);
    };
  }

  private emit<K extends keyof Events>(event: K, ...args: Parameters<Events[K]>) {
    for (const fn of this.listeners[event]) (fn as any)(...args);
  }

  /** Start the preloaded next track right away. Returns true if it did. */
  private advanceToStandby() {
    if (!this.standbySrc) return false;
    const finished = this.current;
    this.current = this.standby;
    this.standby = finished;
    this.gain = this.standbyGain;
    this.autoAdvancedSrc = this.standbySrc;
    this.standbySrc = null;
    this.applyVolume();
    this.current.loop = this.loop;
    this.current.currentTime = 0;
    this.resumeContext();
    this.current.play().catch(() => undefined);
    this.emit("loaded", this.duration);

    finished.removeAttribute("src");
    finished.load();
    return true;
  }

  load(src: string, opts: { autoplay?: boolean; startAt?: number; gain?: number } = {}) {
    const { autoplay = true, startAt = 0, gain = 1 } = opts;
    const token = ++this.loadToken;

    // Already started by advanceToStandby for this exact track.
    if (this.autoAdvancedSrc === src && this.current.getAttribute("src") === src) {
      this.autoAdvancedSrc = null;
      this.gain = gain;
      this.applyVolume();
      return;
    }
    this.autoAdvancedSrc = null;

    if (this.standbySrc === src) {
      // Swap in the preloaded element.
      const old = this.current;
      this.current = this.standby;
      this.standby = old;
      this.standbySrc = null;
      old.pause();
      old.removeAttribute("src");
      old.load();
      this.current.currentTime = startAt || 0;
      if (this.current.readyState >= 1) this.emit("loaded", this.duration);
    } else {
      this.current.pause();
      this.pendingSeek = startAt > 0 ? startAt : null;
      this.current.src = src;
      this.current.load();
    }

    this.gain = gain;
    this.current.loop = this.loop;
    this.applyVolume();

    if (autoplay) {
      this.resumeContext();
      this.current.play().catch((err) => {
        if (token === this.loadToken && err?.name !== "AbortError") {
          this.emit("error", err?.message || "Playback failed");
        }
      });
    }
  }

  /** Preload the next track into the standby element. */
  preload(src: string | null, gain = 1) {
    if (!src) {
      this.clearStandby();
      return;
    }
    if (this.standbySrc === src) {
      this.standbyGain = gain;
      return;
    }
    this.standbySrc = src;
    this.standbyGain = gain;
    this.standby.loop = false;
    this.standby.src = src;
    this.standby.load();
  }

  clearStandby() {
    if (!this.standbySrc) return;
    this.standbySrc = null;
    this.standby.removeAttribute("src");
    this.standby.load();
  }

  stop() {
    this.current.pause();
    this.current.removeAttribute("src");
    this.current.load();
    this.clearStandby();
  }

  play() {
    if (!this.current.getAttribute("src")) return;
    this.resumeContext();
    this.current.play().catch(() => undefined);
  }

  pause() {
    this.current.pause();
  }

  toggle() {
    if (this.current.paused) this.play();
    else this.pause();
  }

  seek(seconds: number) {
    if (!Number.isFinite(seconds)) return;
    const d = this.duration;
    this.current.currentTime = d ? Math.min(Math.max(0, seconds), Math.max(0, d - 0.25)) : Math.max(0, seconds);
    this.emit("timeupdate", this.current.currentTime, d);
  }

  setLoop(loop: boolean) {
    this.loop = loop;
    this.current.loop = loop;
  }

  setVolume(volume: number) {
    this.volume = clamp01(volume);
    this.applyVolume();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.applyVolume();
  }

  setGain(gain: number) {
    this.gain = gain;
    this.applyVolume();
  }

  private applyVolume() {
    // Perceptual curve: slider position -> amplitude.
    const amplitude = this.muted ? 0 : this.volume * this.volume;
    const level = clamp01(amplitude * this.gain);
    if (!this.ctx) {
      this.current.volume = level;
      return;
    }
    this.current.volume = 1;
    this.standby.volume = 1;
    const t = this.ctx.currentTime;
    this.elementGains.get(this.current)?.gain.setTargetAtTime(level, t, 0.01);
    // The standby element is paused; give it its own level ready for the switch.
    this.elementGains.get(this.standby)?.gain.setValueAtTime(clamp01(amplitude * this.standbyGain), t);
  }

  /* ------------------------------ equalizer ------------------------------ */

  private resumeContext() {
    if (this.ctx?.state === "suspended") this.ctx.resume().catch(() => undefined);
  }

  private ensureGraph() {
    if (this.ctx) return true;
    try {
      const ctx = new AudioContext({ latencyHint: "playback" });
      const preamp = ctx.createGain();
      for (const el of [this.current, this.standby]) {
        const gain = ctx.createGain();
        ctx.createMediaElementSource(el).connect(gain);
        gain.connect(preamp);
        this.elementGains.set(el, gain);
      }
      preamp.connect(ctx.destination);
      this.ctx = ctx;
      this.preamp = preamp;
      this.applyVolume();
      return true;
    } catch (err) {
      console.error("Could not start the equalizer:", err);
      this.ctx = null;
      return false;
    }
  }

  /** Apply equalizer settings. Cheap to call on every slider move. */
  setEq(eq: EqSettings) {
    this.eq = eq;
    if (!eq.enabled && !this.ctx) return; // never used: keep the direct path
    if (!this.ensureGraph()) return;
    const ctx = this.ctx!;
    const preamp = this.preamp!;

    const active = eq.enabled ? eq.bands : [];
    const keys = active.map(bandNodeKey);
    const sameShape =
      keys.length === this.bandNodes.length && keys.every((k, i) => k === this.bandNodes[i].key);

    if (sameShape) {
      active.forEach((b, i) => {
        const { node } = this.bandNodes[i];
        if (node instanceof BiquadFilterNode) setBiquad(node, b, ctx, true);
      });
    } else {
      // Rewire: preamp -> bands -> destination.
      preamp.disconnect();
      for (const { node } of this.bandNodes) node.disconnect();
      this.bandNodes = active.map((b, i) => ({ key: keys[i], node: createBandNode(ctx, b) }));
      let tail: AudioNode = preamp;
      for (const { node } of this.bandNodes) {
        tail.connect(node);
        tail = node;
      }
      tail.connect(ctx.destination);
    }

    const preampGain = eq.enabled ? Math.pow(10, eq.preamp / 20) : 1;
    preamp.gain.setTargetAtTime(preampGain, ctx.currentTime, 0.015);
    this.resumeContext();
  }

  get eqActive() {
    return !!(this.ctx && this.eq?.enabled);
  }

  get outputSampleRate() {
    return this.ctx?.sampleRate ?? null;
  }

  get position() {
    return this.current.currentTime || 0;
  }

  get duration() {
    const d = this.current.duration;
    return Number.isFinite(d) ? d : 0;
  }

  get playing() {
    return !this.current.paused && !this.current.ended;
  }

  get hasSource() {
    return !!this.current.getAttribute("src");
  }

  get currentSrc() {
    return this.current.getAttribute("src");
  }
}
