/*
 * Equalizer settings, presets, AutoEQ / Equalizer APO import, and the filter
 * math shared by the audio engine and the response graph.
 */

export type BandType = "peaking" | "lowshelf" | "highshelf" | "lowpass" | "highpass" | "notch";

export type EqBand = {
  type: BandType;
  freq: number; // Hz
  gain: number; // dB (peaking / shelves)
  q: number; // linear Q, as in Equalizer APO
};

export type EqSettings = {
  enabled: boolean;
  preamp: number; // dB
  bands: EqBand[];
  preset: string | null; // name of the preset the bands came from, null once edited
};

export type EqPreset = { name: string; preamp: number; bands: EqBand[]; builtIn?: boolean };

export const EQ_KEY = "wora.eq";
export const EQ_PRESETS_KEY = "wora.eq.presets";
export const EQ_EVENT = "wora:eq-changed";
export const MAX_BANDS = 20;
export const GAIN_RANGE = 15;
export const MIN_FREQ = 20;
export const MAX_FREQ = 20000;

export const BAND_TYPES: { value: BandType; label: string; short: string }[] = [
  { value: "peaking", label: "Peak", short: "PK" },
  { value: "lowshelf", label: "Low shelf", short: "LSC" },
  { value: "highshelf", label: "High shelf", short: "HSC" },
  { value: "lowpass", label: "Low pass", short: "LPQ" },
  { value: "highpass", label: "High pass", short: "HPQ" },
  { value: "notch", label: "Notch", short: "NO" },
];

export const hasGain = (type: BandType) => type === "peaking" || type === "lowshelf" || type === "highshelf";

/* ------------------------------------------------------------------ */
/* Presets                                                             */
/* ------------------------------------------------------------------ */

const GRAPHIC_FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const graphic = (name: string, gains: number[]): EqPreset => ({
  name,
  preamp: -Math.max(0, ...gains),
  builtIn: true,
  bands: GRAPHIC_FREQS.map((freq, i) => ({ type: "peaking", freq, gain: gains[i], q: 1.41 })),
});

export const BUILT_IN_PRESETS: EqPreset[] = [
  graphic("Flat", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
  graphic("Bass Boost", [6, 5, 4, 2, 0, 0, 0, 0, 0, 0]),
  graphic("Bass Reducer", [-6, -5, -4, -2, 0, 0, 0, 0, 0, 0]),
  graphic("Treble Boost", [0, 0, 0, 0, 0, 0, 1, 3, 5, 6]),
  graphic("Treble Reducer", [0, 0, 0, 0, 0, 0, -1, -3, -5, -6]),
  graphic("Loudness", [5, 4, 1, 0, -1, 0, -1, 1, 4, 5]),
  graphic("Vocal", [-2, -2, -1, 1, 3, 3, 2, 1, 0, -1]),
  graphic("Acoustic", [4, 4, 3, 1, 2, 1, 3, 3, 3, 2]),
  graphic("Rock", [4, 3, 2, 1, -1, -1, 1, 2, 3, 4]),
  graphic("Electronic", [4, 3, 1, 0, -2, 2, 1, 1, 3, 4]),
  graphic("Jazz", [3, 2, 1, 2, -1, -1, 0, 1, 2, 3]),
  graphic("Classical", [4, 3, 2, 1, 0, 0, 0, 1, 2, 3]),
];

export const DEFAULT_EQ: EqSettings = {
  enabled: false,
  preamp: 0,
  bands: BUILT_IN_PRESETS[0].bands,
  preset: "Flat",
};

/* ------------------------------------------------------------------ */
/* Storage                                                             */
/* ------------------------------------------------------------------ */

const finite = (n: unknown, fallback: number) => (typeof n === "number" && Number.isFinite(n) ? n : fallback);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export const sanitizeBand = (b: Partial<EqBand>): EqBand => ({
  type: BAND_TYPES.some((t) => t.value === b?.type) ? (b.type as BandType) : "peaking",
  freq: clamp(finite(b?.freq, 1000), MIN_FREQ, MAX_FREQ),
  gain: clamp(finite(b?.gain, 0), -30, 30),
  q: clamp(finite(b?.q, 0.707), 0.05, 30),
});

const sanitize = (s: any): EqSettings => ({
  enabled: !!s?.enabled,
  preamp: clamp(finite(s?.preamp, 0), -30, 12),
  bands: Array.isArray(s?.bands) ? s.bands.slice(0, MAX_BANDS).map(sanitizeBand) : DEFAULT_EQ.bands,
  preset: typeof s?.preset === "string" ? s.preset : null,
});

export const loadEq = (): EqSettings => {
  if (typeof window === "undefined") return DEFAULT_EQ;
  try {
    const raw = localStorage.getItem(EQ_KEY);
    return raw ? sanitize(JSON.parse(raw)) : DEFAULT_EQ;
  } catch {
    return DEFAULT_EQ;
  }
};

export const saveEq = (settings: EqSettings) => {
  localStorage.setItem(EQ_KEY, JSON.stringify(settings));
  window.dispatchEvent(new CustomEvent(EQ_EVENT, { detail: settings }));
};

export const loadCustomPresets = (): EqPreset[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(EQ_PRESETS_KEY) || "[]");
    return Array.isArray(raw)
      ? raw
          .filter((p) => typeof p?.name === "string" && Array.isArray(p?.bands))
          .map((p) => ({ name: p.name, preamp: finite(p.preamp, 0), bands: p.bands.slice(0, MAX_BANDS).map(sanitizeBand) }))
      : [];
  } catch {
    return [];
  }
};

export const saveCustomPresets = (presets: EqPreset[]) => {
  localStorage.setItem(
    EQ_PRESETS_KEY,
    JSON.stringify(presets.map(({ name, preamp, bands }) => ({ name, preamp, bands }))),
  );
};

/* ------------------------------------------------------------------ */
/* AutoEQ / Equalizer APO ParametricEQ.txt                             */
/* ------------------------------------------------------------------ */

const APO_TYPES: Record<string, BandType> = {
  PK: "peaking",
  PEQ: "peaking",
  LS: "lowshelf",
  LSC: "lowshelf",
  HS: "highshelf",
  HSC: "highshelf",
  LP: "lowpass",
  LPQ: "lowpass",
  HP: "highpass",
  HPQ: "highpass",
  NO: "notch",
};

export type ParsedEq = { preamp: number; bands: EqBand[]; skipped: string[] };

/** Parse an Equalizer APO / AutoEQ "ParametricEQ.txt" file. */
export const parseParametricEq = (text: string): ParsedEq => {
  let preamp = 0;
  const bands: EqBand[] = [];
  const skipped: string[] = [];

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;

    const pre = /^preamp\s*:\s*([-+]?\d+(?:[.,]\d+)?)\s*db/i.exec(line);
    if (pre) {
      preamp += parseFloat(pre[1].replace(",", "."));
      continue;
    }

    const filter = /^filter(?:\s*\d+)?\s*:\s*(on|off)\s+([a-z]+)\s*(.*)$/i.exec(line);
    if (!filter) continue;
    if (filter[1].toLowerCase() === "off") continue;

    const type = APO_TYPES[filter[2].toUpperCase()];
    const rest = filter[3];
    const num = (label: string) => {
      const m = new RegExp(`${label}\\s+([-+]?\\d+(?:[.,]\\d+)?)`, "i").exec(rest);
      return m ? parseFloat(m[1].replace(",", ".")) : null;
    };
    const fc = num("Fc");
    if (!type || fc == null) {
      skipped.push(rawLine.trim());
      continue;
    }
    if (bands.length >= MAX_BANDS) {
      skipped.push(rawLine.trim());
      continue;
    }
    // Shelves written without Q (LS/HS) use APO's default 0.9 dB/oct slope ≈ Q 0.707.
    const q = num("Q") ?? (type === "peaking" ? 1 : 0.707);
    bands.push(sanitizeBand({ type, freq: fc, gain: num("Gain") ?? 0, q }));
  }

  return { preamp, bands, skipped };
};

const fmt = (n: number, digits: number) => String(Number(n.toFixed(digits)));

export const toParametricEq = (preamp: number, bands: EqBand[]) =>
  [
    `Preamp: ${fmt(preamp, 1)} dB`,
    ...bands.map((b, i) => {
      const short = BAND_TYPES.find((t) => t.value === b.type)?.short ?? "PK";
      const gain = hasGain(b.type) ? ` Gain ${fmt(b.gain, 1)} dB` : "";
      return `Filter ${i + 1}: ON ${short} Fc ${fmt(b.freq, 0)} Hz${gain} Q ${fmt(b.q, 2)}`;
    }),
  ].join("\n");

/* ------------------------------------------------------------------ */
/* Filter nodes                                                        */
/* ------------------------------------------------------------------ */

// Web Audio shelves have a fixed slope equal to Q = 1/√2. Shelves with any
// other Q are built as IIR filters from the Audio EQ Cookbook formulas.
const SHELF_Q = Math.SQRT1_2;
const needsIir = (b: EqBand) => (b.type === "lowshelf" || b.type === "highshelf") && Math.abs(b.q - SHELF_Q) > 0.02;

const shelfCoefficients = (b: EqBand, sampleRate: number) => {
  const A = Math.pow(10, b.gain / 40);
  const w0 = (2 * Math.PI * Math.min(b.freq, sampleRate / 2 - 1)) / sampleRate;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * b.q);
  const s = 2 * Math.sqrt(A) * alpha;
  if (b.type === "lowshelf") {
    return {
      ff: [A * (A + 1 - (A - 1) * cos + s), 2 * A * (A - 1 - (A + 1) * cos), A * (A + 1 - (A - 1) * cos - s)],
      fb: [A + 1 + (A - 1) * cos + s, -2 * (A - 1 + (A + 1) * cos), A + 1 + (A - 1) * cos - s],
    };
  }
  return {
    ff: [A * (A + 1 + (A - 1) * cos + s), -2 * A * (A - 1 + (A + 1) * cos), A * (A + 1 + (A - 1) * cos - s)],
    fb: [A + 1 - (A - 1) * cos + s, 2 * (A - 1 - (A + 1) * cos), A + 1 - (A - 1) * cos - s],
  };
};

/** Identifies the node a band needs; bands with the same key can be updated in place. */
export const bandNodeKey = (b: EqBand) =>
  needsIir(b) ? `iir:${b.type}:${b.freq}:${b.gain}:${b.q}` : `biquad:${b.type}`;

export type FilterNode = BiquadFilterNode | IIRFilterNode;

export const createBandNode = (ctx: BaseAudioContext, b: EqBand): FilterNode => {
  if (needsIir(b)) {
    const { ff, fb } = shelfCoefficients(b, ctx.sampleRate);
    return ctx.createIIRFilter(ff, fb);
  }
  const node = ctx.createBiquadFilter();
  node.type = b.type;
  setBiquad(node, b, ctx);
  return node;
};

/** Update a biquad in place (smoothly when the context is running). */
export const setBiquad = (node: BiquadFilterNode, b: EqBand, ctx: BaseAudioContext, smooth = false) => {
  const freq = Math.min(b.freq, ctx.sampleRate / 2 - 1);
  // Web Audio's lowpass/highpass Q is a resonance in dB; Equalizer APO's is linear.
  const q = b.type === "lowpass" || b.type === "highpass" ? 20 * Math.log10(b.q) : b.q;
  const gain = hasGain(b.type) ? b.gain : 0;
  if (smooth) {
    const t = ctx.currentTime;
    node.frequency.setTargetAtTime(freq, t, 0.015);
    node.Q.setTargetAtTime(q, t, 0.015);
    node.gain.setTargetAtTime(gain, t, 0.015);
  } else {
    node.frequency.value = freq;
    node.Q.value = q;
    node.gain.value = gain;
  }
};

/* ------------------------------------------------------------------ */
/* Frequency response (for the graph and clipping warnings)            */
/* ------------------------------------------------------------------ */

let responseCtx: OfflineAudioContext | null = null;

export const logFrequencies = (count: number, lo = MIN_FREQ, hi = MAX_FREQ) =>
  Float32Array.from({ length: count }, (_, i) => lo * Math.pow(hi / lo, i / (count - 1)));

/** Combined response of all bands in dB at each frequency, preamp included. */
export const frequencyResponse = (preamp: number, bands: EqBand[], freqs: Float32Array): Float32Array => {
  responseCtx ??= new OfflineAudioContext(1, 128, 48000);
  const total = new Float32Array(freqs.length).fill(preamp);
  const mag = new Float32Array(freqs.length);
  const phase = new Float32Array(freqs.length);
  for (const b of bands) {
    const node = createBandNode(responseCtx, b);
    node.getFrequencyResponse(freqs, mag, phase);
    for (let i = 0; i < freqs.length; i++) total[i] += 20 * Math.log10(Math.max(mag[i], 1e-6));
  }
  return total;
};

/** Highest boost the bands add, ignoring the preamp. */
export const peakBoost = (bands: EqBand[]) => {
  const r = frequencyResponse(0, bands, logFrequencies(256));
  return Math.max(0, ...r);
};
