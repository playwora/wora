import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IconAdjustmentsHorizontal,
  IconCheck,
  IconClipboardText,
  IconCopy,
  IconDeviceFloppy,
  IconFileImport,
  IconPlus,
  IconTrash,
  IconWand,
  IconX,
} from "@tabler/icons-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  BAND_TYPES,
  BUILT_IN_PRESETS,
  DEFAULT_EQ,
  EQ_EVENT,
  GAIN_RANGE,
  MAX_BANDS,
  MAX_FREQ,
  MIN_FREQ,
  frequencyResponse,
  hasGain,
  loadCustomPresets,
  loadEq,
  logFrequencies,
  parseParametricEq,
  peakBoost,
  sanitizeBand,
  saveCustomPresets,
  saveEq,
  toParametricEq,
  type BandType,
  type EqBand,
  type EqPreset,
  type EqSettings,
} from "@/lib/equalizer";

export const OPEN_EQ_EVENT = "wora:open-eq";
export const openEqualizer = () => window.dispatchEvent(new Event(OPEN_EQ_EVENT));

/** Current EQ settings, kept in sync with changes made anywhere in the app. */
export const useEqSettings = () => {
  // Start from the default so server-rendered markup matches, then load.
  const [eq, setEq] = useState<EqSettings>(DEFAULT_EQ);
  useEffect(() => {
    setEq(loadEq());
    const onChange = (e: Event) => setEq((e as CustomEvent<EqSettings>).detail ?? loadEq());
    window.addEventListener(EQ_EVENT, onChange);
    return () => window.removeEventListener(EQ_EVENT, onChange);
  }, []);
  const update = useCallback((next: EqSettings) => {
    setEq(next);
    saveEq(next);
  }, []);
  return [eq, update] as const;
};

const formatFreq = (f: number) => (f >= 1000 ? `${Number((f / 1000).toFixed(f >= 10000 ? 0 : 1))}k` : `${Math.round(f)}`);
const formatDb = (db: number) => `${db > 0 ? "+" : ""}${db.toFixed(1)}`;

/* ------------------------------------------------------------------ */
/* Response graph                                                      */
/* ------------------------------------------------------------------ */

const W = 640;
const H = 200;
const DB_RANGE = GAIN_RANGE + 3;
const xOf = (f: number) => (Math.log(f / MIN_FREQ) / Math.log(MAX_FREQ / MIN_FREQ)) * W;
const fOf = (x: number) => MIN_FREQ * Math.pow(MAX_FREQ / MIN_FREQ, Math.min(1, Math.max(0, x / W)));
const yOf = (db: number) => H / 2 - (Math.max(-DB_RANGE, Math.min(DB_RANGE, db)) / DB_RANGE) * (H / 2);
const dbOf = (y: number) => ((H / 2 - y) / (H / 2)) * DB_RANGE;
const FREQS = logFrequencies(240);

const ResponseGraph = ({
  eq,
  selected,
  onSelect,
  onBandChange,
}: {
  eq: EqSettings;
  selected: number | null;
  onSelect: (i: number | null) => void;
  onBandChange: (i: number, band: EqBand) => void;
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<number | null>(null);

  const path = useMemo(() => {
    // The curve shows the bands' shape; the preamp is drawn as its own line.
    const r = frequencyResponse(0, eq.bands, FREQS);
    return Array.from(FREQS, (f, i) => `${i ? "L" : "M"}${xOf(f).toFixed(1)},${yOf(r[i]).toFixed(1)}`).join(" ");
  }, [eq.bands]);

  const toLocal = (e: React.PointerEvent) => {
    const rect = svgRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * W, y: ((e.clientY - rect.top) / rect.height) * H };
  };

  const onMove = (e: React.PointerEvent) => {
    if (drag.current == null) return;
    const i = drag.current;
    const b = eq.bands[i];
    const { x, y } = toLocal(e);
    const freq = Math.round(fOf(x));
    const gain = hasGain(b.type) ? Math.round(Math.max(-GAIN_RANGE, Math.min(GAIN_RANGE, dbOf(y))) * 10) / 10 : b.gain;
    onBandChange(i, { ...b, freq, gain });
  };

  const onWheel = (i: number) => (e: React.WheelEvent) => {
    const b = eq.bands[i];
    const q = Math.round(Math.max(0.1, Math.min(20, b.q * (e.deltaY < 0 ? 1.1 : 1 / 1.1))) * 100) / 100;
    onBandChange(i, { ...b, q });
  };

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${W} ${H}`}
      className="w-full touch-none rounded-xl bg-black/5 select-none dark:bg-white/5"
      onPointerMove={onMove}
      onPointerUp={() => (drag.current = null)}
      onPointerLeave={() => (drag.current = null)}
      onPointerDown={(e) => e.target === svgRef.current && onSelect(null)}
    >
      {[-12, -6, 6, 12].map((db) => (
        <g key={db}>
          <line x1={0} x2={W} y1={yOf(db)} y2={yOf(db)} className="stroke-black/5 dark:stroke-white/5" />
          <text x={4} y={yOf(db) - 3} className="fill-black/30 text-[9px] dark:fill-white/30">
            {formatDb(db)}
          </text>
        </g>
      ))}
      <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="stroke-black/15 dark:stroke-white/15" />
      {[50, 100, 200, 500, 1000, 2000, 5000, 10000].map((f) => (
        <g key={f}>
          <line x1={xOf(f)} x2={xOf(f)} y1={0} y2={H} className="stroke-black/5 dark:stroke-white/5" />
          <text x={xOf(f) + 3} y={H - 4} className="fill-black/30 text-[9px] dark:fill-white/30">
            {formatFreq(f)}
          </text>
        </g>
      ))}
      {eq.preamp !== 0 && (
        <g>
          <line
            x1={0}
            x2={W}
            y1={yOf(eq.preamp)}
            y2={yOf(eq.preamp)}
            strokeDasharray="4 4"
            className="stroke-black/40 dark:stroke-white/40"
          />
          <text x={W - 4} y={yOf(eq.preamp) - 4} textAnchor="end" className="fill-black/40 text-[9px] dark:fill-white/40">
            preamp {formatDb(eq.preamp)}
          </text>
        </g>
      )}
      <path
        d={path}
        fill="none"
        strokeWidth={2}
        className={eq.enabled ? "stroke-black dark:stroke-white" : "stroke-black/30 dark:stroke-white/30"}
      />
      {eq.bands.map((b, i) => (
        <circle
          key={i}
          cx={xOf(b.freq)}
          cy={yOf(hasGain(b.type) ? b.gain : 0)}
          r={selected === i ? 7 : 5}
          className={`cursor-grab ${
            selected === i ? "fill-black dark:fill-white" : "fill-black/40 hover:fill-black/70 dark:fill-white/40 dark:hover:fill-white/70"
          }`}
          onPointerDown={(e) => {
            e.stopPropagation();
            (e.target as Element).setPointerCapture?.(e.pointerId);
            drag.current = i;
            onSelect(i);
          }}
          onWheel={onWheel(i)}
        >
          <title>{`Band ${i + 1}: ${formatFreq(b.freq)} Hz${hasGain(b.type) ? ` ${formatDb(b.gain)} dB` : ""}, Q ${b.q}`}</title>
        </circle>
      ))}
    </svg>
  );
};

/* ------------------------------------------------------------------ */
/* Band rows                                                           */
/* ------------------------------------------------------------------ */

/** Number input that commits on blur / Enter, so typing isn't interrupted. */
const NumberField = ({
  value,
  onCommit,
  min,
  max,
  className,
  title,
}: {
  value: number;
  onCommit: (n: number) => void;
  min: number;
  max: number;
  className?: string;
  title?: string;
}) => {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = parseFloat(text.replace(",", "."));
    if (Number.isFinite(n)) onCommit(Math.min(max, Math.max(min, n)));
    else setText(String(value));
  };
  return (
    <Input
      value={text}
      title={title}
      inputMode="decimal"
      className={`h-7 px-2 text-right tabular-nums ${className ?? ""}`}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
};

const BandRow = ({
  index,
  band,
  selected,
  onSelect,
  onChange,
  onRemove,
}: {
  index: number;
  band: EqBand;
  selected: boolean;
  onSelect: () => void;
  onChange: (b: EqBand) => void;
  onRemove: () => void;
}) => (
  <div
    className={`grid grid-cols-[1.5rem_7rem_5rem_1fr_3.5rem_4rem_1.5rem] items-center gap-2 rounded-lg px-2 py-1 ${
      selected ? "bg-black/5 dark:bg-white/10" : ""
    }`}
    onPointerDown={onSelect}
  >
    <span className="text-center opacity-40 tabular-nums">{index + 1}</span>
    <Select value={band.type} onValueChange={(v) => onChange({ ...band, type: v as BandType })}>
      <SelectTrigger className="h-7 text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {BAND_TYPES.map((t) => (
          <SelectItem key={t.value} value={t.value}>
            {t.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
    <div className="flex items-center gap-1">
      <NumberField value={band.freq} min={MIN_FREQ} max={MAX_FREQ} onCommit={(freq) => onChange({ ...band, freq })} title="Frequency (Hz)" />
      <span className="opacity-40">Hz</span>
    </div>
    {hasGain(band.type) ? (
      <Slider
        value={[band.gain]}
        min={-GAIN_RANGE}
        max={GAIN_RANGE}
        step={0.1}
        onValueChange={(v) => onChange({ ...band, gain: v[0] })}
        onDoubleClick={() => onChange({ ...band, gain: 0 })}
        title="Gain (double-click to reset)"
      />
    ) : (
      <span className="opacity-30">no gain</span>
    )}
    {hasGain(band.type) ? (
      <NumberField
        value={Math.round(band.gain * 10) / 10}
        min={-30}
        max={30}
        onCommit={(gain) => onChange({ ...band, gain })}
        title="Gain (dB)"
      />
    ) : (
      <span />
    )}
    <div className="flex items-center gap-1">
      <span className="opacity-40">Q</span>
      <NumberField value={band.q} min={0.05} max={30} onCommit={(q) => onChange({ ...band, q })} title="Q (bandwidth)" />
    </div>
    <button className="opacity-30 hover:opacity-100" onClick={onRemove} title="Remove band">
      <IconX size={14} />
    </button>
  </div>
);

/* ------------------------------------------------------------------ */
/* Panel                                                               */
/* ------------------------------------------------------------------ */

const CUSTOM = "__custom__";

export const EqualizerPanel = () => {
  const [eq, setEq] = useEqSettings();
  const [customPresets, setCustomPresets] = useState<EqPreset[]>([]);
  useEffect(() => setCustomPresets(loadCustomPresets()), []);
  const [selected, setSelected] = useState<number | null>(null);
  const [savingName, setSavingName] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const peak = useMemo(() => peakBoost(eq.bands), [eq.bands]);
  const headroom = eq.preamp + peak;

  const edit = (patch: Partial<EqSettings>) => setEq({ ...eq, preset: null, ...patch });
  const setBand = (i: number, b: EqBand) => edit({ bands: eq.bands.map((x, j) => (j === i ? sanitizeBand(b) : x)) });

  const applyPreset = (p: EqPreset) => {
    setSelected(null);
    setEq({ ...eq, enabled: true, preamp: p.preamp, bands: p.bands, preset: p.name });
  };

  const choosePreset = (name: string) => {
    const p = [...BUILT_IN_PRESETS, ...customPresets].find((x) => x.name === name);
    if (p) applyPreset(p);
  };

  const storePreset = (preset: EqPreset) => {
    const next = [...customPresets.filter((p) => p.name !== preset.name), preset].sort((a, b) => a.name.localeCompare(b.name));
    setCustomPresets(next);
    saveCustomPresets(next);
  };

  const savePreset = () => {
    const name = savingName?.trim();
    if (!name) return;
    if (BUILT_IN_PRESETS.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      toast("That name belongs to a built-in preset.");
      return;
    }
    storePreset({ name, preamp: eq.preamp, bands: eq.bands });
    setEq({ ...eq, preset: name });
    setSavingName(null);
    toast(`Saved preset "${name}"`);
  };

  const deletePreset = () => {
    const next = customPresets.filter((p) => p.name !== eq.preset);
    setCustomPresets(next);
    saveCustomPresets(next);
    setEq({ ...eq, preset: null });
  };

  const importText = (text: string, name: string) => {
    const parsed = parseParametricEq(text);
    if (!parsed.bands.length) {
      toast("No filters found. Expecting an Equalizer APO / AutoEQ ParametricEQ.txt.");
      return false;
    }
    const preset = { name, preamp: parsed.preamp, bands: parsed.bands };
    storePreset(preset);
    applyPreset(preset);
    toast(
      `Imported "${name}": ${parsed.bands.length} filters, preamp ${formatDb(parsed.preamp)} dB` +
        (parsed.skipped.length ? `. Skipped ${parsed.skipped.length} unsupported line(s).` : ""),
    );
    return true;
  };

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const name = file.name.replace(/\.txt$/i, "").replace(/\s*ParametricEQ$/i, "").trim() || "Imported";
    importText(await file.text(), name);
  };

  const copyExport = async () => {
    await navigator.clipboard.writeText(toParametricEq(eq.preamp, eq.bands));
    toast("Copied as Equalizer APO ParametricEQ.txt");
  };

  const addBand = () => {
    if (eq.bands.length >= MAX_BANDS) return;
    edit({ bands: [...eq.bands, { type: "peaking", freq: 1000, gain: 0, q: 1 }] });
    setSelected(eq.bands.length);
  };

  const isCustom = customPresets.some((p) => p.name === eq.preset);

  return (
    <div className="flex flex-col gap-4 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 pr-2">
          <Switch checked={eq.enabled} onCheckedChange={(enabled) => setEq({ ...eq, enabled })} />
          <span className="font-medium">{eq.enabled ? "On" : "Off"}</span>
        </div>

        <div className="w-44">
          <Select value={eq.preset ?? CUSTOM} onValueChange={(v) => v !== CUSTOM && choosePreset(v)}>
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {!eq.preset && <SelectItem value={CUSTOM}>Custom</SelectItem>}
              {customPresets.length > 0 && (
                <SelectGroup>
                  <SelectLabel>Your presets</SelectLabel>
                  {customPresets.map((p) => (
                    <SelectItem key={p.name} value={p.name}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
              <SelectGroup>
                <SelectLabel>Built in</SelectLabel>
                {BUILT_IN_PRESETS.map((p) => (
                  <SelectItem key={p.name} value={p.name}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        {savingName == null ? (
          <Button variant="ghost" className="h-8 px-2 text-xs" onClick={() => setSavingName(eq.preset && isCustom ? eq.preset : "")} title="Save as preset">
            <IconDeviceFloppy size={14} /> Save
          </Button>
        ) : (
          <div className="flex items-center gap-1">
            <Input
              autoFocus
              className="h-8 w-36"
              placeholder="Preset name"
              value={savingName}
              onChange={(e) => setSavingName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") savePreset();
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setSavingName(null);
                }
              }}
            />
            <Button variant="ghost" className="h-8 px-2" onClick={savePreset} title="Save">
              <IconCheck size={14} />
            </Button>
            <Button variant="ghost" className="h-8 px-2" onClick={() => setSavingName(null)} title="Cancel">
              <IconX size={14} />
            </Button>
          </div>
        )}
        {isCustom && (
          <Button variant="ghost" className="h-8 px-2 text-xs" onClick={deletePreset} title={`Delete preset "${eq.preset}"`}>
            <IconTrash size={14} />
          </Button>
        )}

        <div className="ml-auto flex items-center gap-1">
          <input ref={fileRef} type="file" accept=".txt,text/plain" className="hidden" onChange={onFile} />
          <Button variant="ghost" className="h-8 px-2 text-xs" onClick={() => fileRef.current?.click()} title="Import an AutoEQ / Equalizer APO ParametricEQ.txt file">
            <IconFileImport size={14} /> Import
          </Button>
          <Button variant="ghost" className="h-8 px-2 text-xs" onClick={() => setPasteText(pasteText == null ? "" : null)} title="Paste ParametricEQ text">
            <IconClipboardText size={14} /> Paste
          </Button>
          <Button variant="ghost" className="h-8 px-2 text-xs" onClick={copyExport} title="Copy as ParametricEQ.txt">
            <IconCopy size={14} /> Copy
          </Button>
        </div>
      </div>

      {pasteText != null && (
        <div className="flex flex-col gap-2">
          <textarea
            autoFocus
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={"Preamp: -6.2 dB\nFilter 1: ON LSC Fc 105 Hz Gain 2.6 dB Q 0.70\nFilter 2: ON PK Fc 200 Hz Gain -1.5 dB Q 0.50"}
            className="h-28 w-full rounded-xl bg-black/5 p-3 font-mono text-xs focus:outline-hidden dark:bg-white/10"
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" className="h-8 text-xs" onClick={() => setPasteText(null)}>
              Cancel
            </Button>
            <Button className="h-8 text-xs" onClick={() => importText(pasteText, "Pasted EQ") && setPasteText(null)}>
              Import
            </Button>
          </div>
        </div>
      )}

      <ResponseGraph eq={eq} selected={selected} onSelect={setSelected} onBandChange={setBand} />

      <div className="flex items-center gap-3">
        <span className="w-14 font-medium">Preamp</span>
        <Slider
          value={[eq.preamp]}
          min={-24}
          max={6}
          step={0.1}
          onValueChange={(v) => edit({ preamp: Math.round(v[0] * 10) / 10 })}
          className="flex-1"
        />
        <span className="w-16 text-right tabular-nums">{formatDb(eq.preamp)} dB</span>
        <Button
          variant="ghost"
          className="h-7 px-2 text-xs"
          title="Lower the preamp just enough to avoid clipping"
          onClick={() => edit({ preamp: -Math.ceil(peak * 10) / 10 })}
        >
          <IconWand size={14} /> Auto
        </Button>
      </div>
      {headroom > 0.05 && (
        <p className="-mt-2 text-amber-600 dark:text-amber-400">
          The bands boost up to {formatDb(peak)} dB, so loud passages can clip. Lower the preamp to {formatDb(-peak)} dB or
          click Auto.
        </p>
      )}

      <div className="flex max-h-64 flex-col gap-1 overflow-y-auto">
        {eq.bands.map((b, i) => (
          <BandRow
            key={i}
            index={i}
            band={b}
            selected={selected === i}
            onSelect={() => setSelected(i)}
            onChange={(nb) => setBand(i, nb)}
            onRemove={() => {
              setSelected(null);
              edit({ bands: eq.bands.filter((_, j) => j !== i) });
            }}
          />
        ))}
      </div>

      <div className="flex items-center justify-between">
        <Button variant="ghost" className="h-8 px-2 text-xs" onClick={addBand} disabled={eq.bands.length >= MAX_BANDS}>
          <IconPlus size={14} /> Add band
        </Button>
        <p className="opacity-40">Drag a dot to move a band, scroll on it to change its width.</p>
      </div>
    </div>
  );
};

/** Dialog opened from the player bar or Settings. */
export const EqualizerDialog = () => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_EQ_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EQ_EVENT, onOpen);
  }, []);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <IconAdjustmentsHorizontal stroke={2} size={16} /> Equalizer
          </DialogTitle>
          <DialogDescription>
            Parametric EQ applied to everything Wora plays. Import AutoEQ headphone profiles or build your own.
          </DialogDescription>
        </DialogHeader>
        <EqualizerPanel />
      </DialogContent>
    </Dialog>
  );
};
