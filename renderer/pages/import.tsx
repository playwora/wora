import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconArrowRight,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconFolder,
  IconHistory,
  IconCopy,
  IconTrash,
  IconRefresh,
  IconX,
} from "@tabler/icons-react";
import Link from "next/link";
import { toast } from "sonner";
import { coverUrl } from "@/lib/media";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import Spinner from "@/components/ui/spinner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Source = "tags" | "folder" | "filename" | "unknown";

type ImportTrack = {
  source: string;
  disc: number | null;
  track: number | null;
  title: string;
  artist: string | null;
  ext: string;
  size: number;
  codec: string | null;
  lossless: boolean;
  sampleRate: number | null;
  bitDepth: number | null;
  bitrate: number | null;
  duration: number | null;
  from: string;
};

type DuplicateGroup = {
  key: string;
  label: string;
  options: string[];
  keep: string;
  note?: string;
};

type TargetPreview = {
  artistDir: string;
  albumDir: string;
  artistExists: boolean;
  albumExists: boolean;
  namingExample: string | null;
  files: { source: string; target: string; exists: boolean }[];
  conflicts: number;
};

type ImportAlbum = {
  id: string;
  sourceFolders: string[];
  artist: string;
  album: string;
  year: number | null;
  artistSource: Source;
  albumSource: Source;
  needsReview: boolean;
  warnings: string[];
  tracks: ImportTrack[];
  duplicates: DuplicateGroup[];
  images: string[];
  coverSource: "folder" | "loose" | "embedded" | "online" | null;
  cover: string | null;
  target: TargetPreview;
};

type ScanResponse = {
  sourceRoot: string | null;
  musicFolder: string;
  albums: ImportAlbum[];
  skipped: string[];
  leftovers: string[];
  lastImport: { id: string; at: string; albums: { artist: string; album: string }[]; files: number } | null;
};

type HistoryItem = {
  importId: string;
  at: string;
  undone: boolean;
  artist: string;
  album: string;
  year?: number | null;
  folder?: string;
  folderRel?: string;
  sourcesRel: string[];
  files?: number;
  skipped?: number;
  artistFolderExisted?: boolean;
  albumFolderExisted?: boolean;
  folderExists: boolean;
  albumId: number | null;
  cover: string | null;
};

const timeAgo = (iso: string) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
};

type Row = ImportAlbum & { include: boolean; expanded: boolean; previewing: boolean };

const notify = (success: boolean, message: string) =>
  toast(
    <div className="flex w-fit items-center gap-2 text-xs">
      {success ? (
        <IconCheck className="text-green-400" stroke={2} size={16} />
      ) : (
        <IconX className="text-red-500" stroke={2} size={16} />
      )}
      {message}
    </div>,
  );

/** Tracks that will be imported once each duplicate group's pick is applied. */
const keptTracks = (a: Pick<ImportAlbum, "tracks" | "duplicates">) => {
  const discard = new Set(a.duplicates.flatMap((d) => d.options.filter((o) => o !== d.keep)));
  return a.tracks.filter((t) => !discard.has(t.source));
};

const discardCount = (a: Pick<ImportAlbum, "duplicates">) =>
  a.duplicates.reduce((n, d) => n + d.options.length - 1, 0);

const qualityLabel = (t: ImportTrack) => {
  const raw = t.codec || t.ext.replace(".", "").toUpperCase();
  const codec = /MPEG.*Layer\s*3/i.test(raw) ? "MP3" : /AAC|MPEG-4/i.test(raw) ? "AAC" : raw;
  if (t.lossless && t.sampleRate) {
    const khz = t.sampleRate / 1000;
    return `${codec} ${t.bitDepth ?? "?"}/${Number.isInteger(khz) ? khz : khz.toFixed(1)}`;
  }
  return t.bitrate ? `${codec} ${Math.round(t.bitrate / 1000)} kbps` : codec;
};

const fmtDuration = (s: number | null) =>
  s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "–:––";

const fmtSize = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;

const isIncomplete = (a: ImportAlbum) => a.warnings.some((w) => w.startsWith("Missing track"));

const basename = (p: string) => p.split(/[\\/]/).pop() || p;

const relative = (p: string, root: string | null) =>
  root && p.startsWith(root) ? p.slice(root.length).replace(/^[\\/]/, "") : p;

const sourceLabel = (s: Source) =>
  s === "tags" ? "from tags" : s === "unknown" ? "unknown" : `guessed from ${s} name`;

export default function ImportPage() {
  const [loading, setLoading] = useState(true);
  const [scan, setScan] = useState<ScanResponse | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const previewTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const rowsRef = useRef<Row[]>([]);
  rowsRef.current = rows;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [res, hist]: [ScanResponse, HistoryItem[]] = await Promise.all([
        window.ipc.invoke("importer:scan"),
        window.ipc.invoke("importer:history", 10),
      ]);
      setScan(res);
      setHistory(hist);
      setRows(
        res.albums.map((a) => ({
          ...a,
          // Ask before importing anything guessed or incomplete.
          include: !a.needsReview && !isIncomplete(a) && a.target.conflicts === 0,
          expanded: a.needsReview,
          previewing: false,
        })),
      );
    } catch (err: any) {
      notify(false, err?.message || "Couldn't read the downloads folder.");
    } finally {
      setLoading(false);
    }
  }, []);

  // After an import the library rescans in the background; refresh the
  // history once it finishes so imported albums get their cover and link.
  useEffect(
    () =>
      window.ipc.on("library-updated", () => {
        window.ipc.invoke("importer:history", 10).then(setHistory).catch(() => undefined);
      }),
    [],
  );

  useEffect(() => {
    load();
    const timers = previewTimers.current;
    return () => timers.forEach((t) => clearTimeout(t));
  }, [load]);

  const update = (id: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  // Re-compute destination paths after the user edits artist/album/year
  // or picks a different copy of a duplicated track.
  const edit = (
    id: string,
    patch: Partial<Pick<Row, "artist" | "album" | "year" | "duplicates">>,
  ) => {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch, previewing: true } : r)));
    const timers = previewTimers.current;
    clearTimeout(timers.get(id));
    timers.set(
      id,
      setTimeout(async () => {
        const row = rowsRef.current.find((r) => r.id === id);
        if (!row) return;
        const target: TargetPreview = await window.ipc.invoke("importer:preview", {
          artist: row.artist,
          album: row.album,
          year: row.year,
          tracks: keptTracks(row),
        });
        update(id, { target, previewing: false });
      }, 350),
    );
  };

  const selected = useMemo(
    () => rows.filter((r) => r.include && r.artist.trim() && r.album.trim()),
    [rows],
  );
  const selectedFiles = selected.reduce((n, r) => n + keptTracks(r).length, 0);
  const selectedDiscards = selected.reduce((n, r) => n + discardCount(r), 0);

  const chooseCopy = (row: Row, key: string, source: string) =>
    edit(row.id, {
      duplicates: row.duplicates.map((d) => (d.key === key ? { ...d, keep: source } : d)),
    });

  const cleanLeftovers = async () => {
    if (!scan?.leftovers.length) return;
    const n = await window.ipc.invoke("importer:cleanLeftovers", scan.leftovers);
    notify(true, `Moved ${n} leftover folder${n === 1 ? "" : "s"} to the Trash.`);
    await load();
  };

  const apply = async () => {
    setApplying(true);
    try {
      const result = await window.ipc.invoke(
        "importer:apply",
        selected.map(({ id, artist, album, year, tracks, images, duplicates }) => ({
          id,
          artist: artist.trim(),
          album: album.trim(),
          year,
          tracks,
          images,
          duplicates: duplicates.map(({ options, keep }) => ({ options, keep })),
        })),
      );
      setConfirmOpen(false);
      notify(
        result.skipped.length === 0,
        `Imported ${result.moved} track${result.moved === 1 ? "" : "s"} into ${result.albums.length} album folder${
          result.albums.length === 1 ? "" : "s"
        }${result.trashed ? `; ${result.trashed} duplicate/leftover item${result.trashed === 1 ? "" : "s"} moved to the Trash` : ""}${
          result.skipped.length ? `; ${result.skipped.length} skipped` : ""
        }.`,
      );
      if (result.skipped.length) console.warn("Skipped during import:", result.skipped);
      await load();
    } catch (err: any) {
      notify(false, err?.message || "Import failed.");
    } finally {
      setApplying(false);
    }
  };

  const undo = async () => {
    const res = await window.ipc.invoke("importer:undo");
    notify(
      res.failed.length === 0,
      res.failed.length
        ? `Restored ${res.restored} files; ${res.failed.length} couldn't be moved back.`
        : `Moved ${res.restored} files back to the downloads folder.${
            res.inTrash ? ` ${res.inTrash} duplicate/leftover item(s) from that import are in the Trash.` : ""
          }`,
    );
    await load();
  };

  const chooseSource = async (reset = false) => {
    const res = await window.ipc.invoke("importer:chooseSource", reset);
    if (!res?.canceled) await load();
  };

  /* ------------------------------ render ------------------------------ */

  return (
    <div className="flex flex-col gap-8">
      <div className="mt-4 flex items-end justify-between gap-4">
        <div className="flex flex-col">
          <div className="text-lg leading-6 font-medium">Import</div>
          <div className="opacity-50">
            Move finished downloads into your library as Artist / Album (Year) / NN - Title.
          </div>
        </div>
        <div className="flex items-center gap-2">
          {scan?.lastImport && (
            <Button
              variant="outline"
              className="max-w-72 text-xs"
              onClick={undo}
              title={`Move these back to the downloads folder: ${scan.lastImport.albums.map((a) => a.album).join(", ")}`}
            >
              <IconArrowBackUp stroke={2} size={14} className="shrink-0" />
              <span className="truncate">
                Undo: {scan.lastImport.albums.map((a) => a.album).join(", ")}
              </span>
            </Button>
          )}
          <Button variant="outline" className="text-xs" onClick={load} disabled={loading}>
            {loading ? <Spinner className="h-3.5 w-3.5" /> : <IconRefresh stroke={2} size={14} />}
            Rescan
          </Button>
          {rows.length > 0 && (
            <Button className="text-xs" disabled={!selected.length || applying} onClick={() => setConfirmOpen(true)}>
              Import {selected.length} album{selected.length === 1 ? "" : "s"} ({selectedFiles} files)
              <IconArrowRight size={14} />
            </Button>
          )}
        </div>
      </div>

      <div className="wora-border flex items-center justify-between gap-4 rounded-2xl p-4 text-xs">
        <div className="flex min-w-0 items-center gap-3">
          <IconFolder stroke={2} size={18} className="shrink-0 opacity-60" />
          <div className="min-w-0">
            <p className="opacity-50">Downloads folder</p>
            <p className="truncate">{scan?.sourceRoot || "No “Soulseek Downloads” folder found in your music folder"}</p>
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" className="text-xs" onClick={() => chooseSource(false)}>
            Choose Folder
          </Button>
          <Button variant="outline" className="text-xs" onClick={() => chooseSource(true)} title="Use Soulseek Downloads inside the music folder">
            Reset
          </Button>
        </div>
      </div>

      {!loading && !!scan?.leftovers.length && (
        <div className="wora-border flex items-center justify-between gap-4 rounded-2xl p-4 text-xs">
          <div className="min-w-0">
            <p>
              {scan.leftovers.length} download folder{scan.leftovers.length === 1 ? " has" : "s have"} no music left, only
              files like .log, .cue or cover images.
            </p>
            <p className="truncate opacity-50">
              {scan.leftovers.map((f) => relative(f, scan.sourceRoot)).join(", ")}
            </p>
          </div>
          <Button variant="outline" className="shrink-0 text-xs" onClick={cleanLeftovers}>
            <IconTrash size={14} /> Move to Trash
          </Button>
        </div>
      )}

      {loading ? (
        <div className="flex h-40 items-center justify-center">
          <Spinner className="h-6 w-6" />
        </div>
      ) : rows.length === 0 ? (
        <div className="flex h-40 flex-col items-center justify-center gap-1 text-sm opacity-50">
          <p>Nothing to import.</p>
          {!!scan?.skipped.length && <p className="text-xs">Unfinished downloads are skipped.</p>}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {rows.map((r) => {
            const missingInfo = !r.artist.trim() || !r.album.trim();
            return (
              <div
                key={r.id}
                className={`wora-border flex flex-col gap-4 rounded-2xl p-5 text-xs transition-opacity ${
                  r.include ? "" : "opacity-60"
                }`}
              >
                <div className="flex items-start gap-5">
                  <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-lg bg-black/5 shadow-lg dark:bg-white/10">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={r.cover || "/coverArt.png"} alt="" className="h-full w-full object-cover" />
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col gap-3">
                    <div className="grid grid-cols-[1fr_1fr_5rem] gap-2">
                      <label className="flex flex-col gap-1">
                        <span className="opacity-50">Artist · {sourceLabel(r.artistSource)}</span>
                        <Input
                          value={r.artist}
                          placeholder="Artist"
                          onChange={(e) => edit(r.id, { artist: e.target.value })}
                          className={!r.artist.trim() || r.artistSource !== "tags" ? "ring-1 ring-amber-500/60" : ""}
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="opacity-50">Album · {sourceLabel(r.albumSource)}</span>
                        <Input
                          value={r.album}
                          placeholder="Album"
                          onChange={(e) => edit(r.id, { album: e.target.value })}
                          className={!r.album.trim() || r.albumSource !== "tags" ? "ring-1 ring-amber-500/60" : ""}
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="opacity-50">Year</span>
                        <Input
                          value={r.year ?? ""}
                          placeholder="—"
                          inputMode="numeric"
                          onChange={(e) => {
                            const v = e.target.value.replace(/\D/g, "").slice(0, 4);
                            edit(r.id, { year: v ? parseInt(v, 10) : null });
                          }}
                        />
                      </label>
                    </div>

                    <div className="flex items-center gap-2 truncate">
                      <IconArrowRight size={13} className="shrink-0 opacity-50" />
                      <span className="truncate">
                        {missingInfo ? (
                          <span className="opacity-50">Enter an artist and album</span>
                        ) : (
                          <>
                            <span className="opacity-50">{basename(scan?.musicFolder || "")}/</span>
                            {r.target.artistDir}/{r.target.albumDir}/
                          </>
                        )}
                      </span>
                      {r.previewing && <Spinner className="h-3 w-3" />}
                      {!missingInfo && r.target.artistExists && (
                        <span className="shrink-0 rounded-md bg-black/5 px-1.5 py-0.5 dark:bg-white/10">existing artist</span>
                      )}
                      {!missingInfo && r.target.albumExists && (
                        <span className="shrink-0 rounded-md bg-black/5 px-1.5 py-0.5 dark:bg-white/10">adds to existing album</span>
                      )}
                      {r.coverSource === "loose" && (
                        <span
                          className="shrink-0 rounded-md bg-black/5 px-1.5 py-0.5 dark:bg-white/10"
                          title="This image was loose at the top of the downloads folder. It will be moved into the album folder."
                        >
                          cover from downloads folder
                        </span>
                      )}
                      {r.coverSource === "online" && (
                        <span
                          className="shrink-0 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-amber-700 dark:text-amber-300"
                          title="No cover image or embedded art. If online lookup is on (Settings), Wora fetches it from Cover Art Archive after importing."
                        >
                          no cover: will look online
                        </span>
                      )}
                      {!missingInfo && r.target.namingExample && (
                        <span
                          className="truncate rounded-md bg-black/5 px-1.5 py-0.5 dark:bg-white/10"
                          title="New files are named like the files already in this album"
                        >
                          named like “{r.target.namingExample}”
                        </span>
                      )}
                    </div>

                    {(r.warnings.length > 0 || r.target.conflicts > 0) && (
                      <ul className="flex flex-col gap-1 text-amber-600 dark:text-amber-400">
                        {r.warnings.map((w) => (
                          <li key={w} className="flex items-start gap-1.5">
                            <IconAlertTriangle size={13} className="mt-px shrink-0" /> {w}
                          </li>
                        ))}
                        {r.target.conflicts > 0 && (
                          <li className="flex items-start gap-1.5">
                            <IconAlertTriangle size={13} className="mt-px shrink-0" />
                            {r.target.conflicts} track(s) are already in this album in your library and will be left in the downloads folder.
                          </li>
                        )}
                      </ul>
                    )}

                    {r.duplicates.length > 0 && (
                      <div className="flex flex-col gap-2 rounded-lg border border-black/10 p-3 dark:border-white/10">
                        <p className="flex items-center gap-1.5">
                          <IconCopy size={13} className="shrink-0" />
                          {r.duplicates.length} track{r.duplicates.length === 1 ? " was" : "s were"} downloaded more than
                          once. The best copy is kept, and the others go to the Trash after import.
                        </p>
                        {r.duplicates.map((d) => (
                          <div key={d.key} className="flex flex-col gap-1">
                            <p className="truncate font-medium">{d.label}</p>
                            {d.options.map((src, i) => {
                              const t = r.tracks.find((x) => x.source === src)!;
                              const kept = d.keep === src;
                              return (
                                <button
                                  key={src}
                                  onClick={() => chooseCopy(r, d.key, src)}
                                  className={`grid grid-cols-[auto_8rem_3rem_4.5rem_1fr_auto] items-center gap-2 rounded-md px-2 py-1 text-left transition ${
                                    kept ? "bg-black/5 dark:bg-white/10" : "opacity-50 hover:opacity-80"
                                  }`}
                                  title={src}
                                >
                                  <span
                                    className={`h-2.5 w-2.5 rounded-full border ${kept ? "border-current bg-current" : "border-current"}`}
                                  />
                                  <span className="truncate">{qualityLabel(t)}</span>
                                  <span className="tabular-nums">{fmtDuration(t.duration)}</span>
                                  <span className="tabular-nums">{fmtSize(t.size)}</span>
                                  <span className="truncate opacity-70">from {t.from || "top of downloads folder"}</span>
                                  <span className="opacity-60">
                                    {kept ? "keep" : "trash"}
                                    {i === 0 ? " · best" : ""}
                                  </span>
                                </button>
                              );
                            })}
                            {d.note && (
                              <p className="flex items-start gap-1.5 text-amber-600 dark:text-amber-400">
                                <IconAlertTriangle size={13} className="mt-px shrink-0" /> {d.note}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <button
                      className="flex w-fit items-center gap-1 opacity-60 hover:opacity-100"
                      onClick={() => update(r.id, { expanded: !r.expanded })}
                    >
                      {r.expanded ? <IconChevronDown size={13} /> : <IconChevronRight size={13} />}
                      {keptTracks(r).length} file{keptTracks(r).length === 1 ? "" : "s"} from{" "}
                      {r.sourceFolders
                        .map((f) => relative(f, scan?.sourceRoot || null) || "top of downloads folder")
                        .join(", ")}
                    </button>

                    {r.expanded && (
                      <div className="flex flex-col gap-1 rounded-lg bg-black/5 p-3 font-mono text-[11px] dark:bg-white/5">
                        {r.target.files.map((f) => (
                          <div key={f.source} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                            <span className="truncate opacity-50" title={f.source}>
                              {basename(f.source)}
                            </span>
                            <IconArrowRight size={11} className="opacity-40" />
                            <span className={`truncate ${f.exists ? "text-amber-600 line-through dark:text-amber-400" : ""}`} title={f.target}>
                              {basename(f.target)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Switch
                      checked={r.include}
                      onCheckedChange={(v) => update(r.id, { include: v })}
                      disabled={missingInfo}
                    />
                    <span className="opacity-50">{r.include ? "Import" : "Skip"}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {history.length > 0 && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            <IconHistory stroke={2} size={16} /> Recently imported
          </div>
          <div className="flex flex-col gap-2 opacity-60">
            {history.map((h, i) => (
              <div
                key={`${h.importId}-${i}`}
                className="wora-border flex items-center gap-4 rounded-xl p-3 text-xs"
              >
                <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-md bg-black/5 grayscale dark:bg-white/10">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={coverUrl(h.cover)} alt="" className="h-full w-full object-cover" />
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <p className="truncate text-sm">
                    {h.artist} <span className="opacity-50">—</span> {h.album}
                    {h.year ? <span className="opacity-50"> ({h.year})</span> : null}
                  </p>
                  <p className="truncate opacity-70">
                    → {h.folderRel || "unknown folder"}
                    {h.artistFolderExisted && <span className="opacity-70"> · added to existing artist folder</span>}
                    {h.albumFolderExisted && <span className="opacity-70"> · merged into existing album folder</span>}
                  </p>
                  {h.sourcesRel.length > 0 && (
                    <p className="truncate opacity-50">from {h.sourcesRel.join(", ")}</p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                  <span>{timeAgo(h.at)}</span>
                  <span className="opacity-60">
                    {h.undone ? (
                      "undone"
                    ) : (
                      <>
                        {h.files ?? "?"} files{h.skipped ? `, ${h.skipped} skipped` : ""}
                        {!h.folderExists && " · folder missing"}
                      </>
                    )}
                  </span>
                </div>
                {!h.undone && h.folderExists && (
                  <div className="flex shrink-0 gap-1">
                    {h.albumId && (
                      <Link href={`/albums/${h.albumId}`}>
                        <Button variant="ghost" className="h-7 px-2 text-xs">Open</Button>
                      </Link>
                    )}
                    <Button
                      variant="ghost"
                      className="h-7 px-2 text-xs"
                      onClick={() => window.ipc.invoke("importer:reveal", h.folder)}
                    >
                      Show in Finder
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move into your library?</DialogTitle>
            <DialogDescription>
              {selectedFiles} files will be renamed and moved out of the downloads folder. You can undo this afterwards.
              {selectedDiscards > 0 &&
                ` ${selectedDiscards} lower-quality duplicate${selectedDiscards === 1 ? "" : "s"} will be moved to the Trash (undo doesn't bring these back, but you can restore them from the Trash).`}
            </DialogDescription>
          </DialogHeader>
          <ul className="flex max-h-64 flex-col gap-1 overflow-auto text-xs">
            {selected.map((r) => (
              <li key={r.id} className="truncate">
                <span className="opacity-50">→</span> {r.target.artistDir}/{r.target.albumDir}{" "}
                <span className="opacity-50">({keptTracks(r).length - r.target.conflicts} files)</span>
              </li>
            ))}
          </ul>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" className="text-xs" onClick={() => setConfirmOpen(false)} disabled={applying}>
              Cancel
            </Button>
            <Button className="text-xs" onClick={apply} disabled={applying}>
              {applying ? <Spinner className="h-3.5 w-3.5" /> : <IconCheck size={14} />}
              Move Files
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
