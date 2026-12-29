"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

import {
  commands,
  type Details,
  type FileTags,
  type TrackMetadata,
} from "@/bindings";
import { Axis, LABEL, type Mark, percent } from "@/components/ui/axis";
import { Cover } from "@/components/ui/cover";
import { Notice } from "@/components/ui/notice";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useTauriEvent } from "@/lib/events";
import { useSignal } from "@/lib/signal";
import { artSrc, cn, convertTime, quality } from "@/lib/utils";

// @hiaaryan: The ruler: three octaves up from 24 kHz, a name at each and small ticks between.
const LOWEST = 24000;
const OCTAVES = 3;
const PARTS = 4;

const share = (rate: number) => Math.log2(Math.max(rate, 1) / LOWEST) / OCTAVES;

const LADDER = Array.from({ length: OCTAVES * PARTS + 1 }, (_, step): Mark => ({
  at: percent(step / (OCTAVES * PARTS)),
  name: step % PARTS ? undefined : `${(LOWEST / 1000) * 2 ** (step / PARTS)}`,
}));

// @hiaaryan: A name a file gives more than once, as its genres often are, becomes one row
// of its different values.
const merged = (facts: [string, string][]) =>
  Array.from(
    facts.reduce(
      (rows, [name, value]) =>
        rows.set(name, (rows.get(name) ?? new Set<string>()).add(value)),
      new Map<string, Set<string>>(),
    ),
    ([name, values]) => [name, [...values].join(", ")],
  );

// @hiaaryan: A level as it is said, in decibels: a factor of a half is "-6.0 dB".
const decibels = (factor: number | null) =>
  `${(20 * Math.log10(factor ?? 1)).toFixed(1)} dB`;

// @hiaaryan: The way from the file to the device, a stop for each thing that changes the
// samples between them. Gold when there is none and the device is wora's alone.
function Path({ file, kind }: { file: FileTags; kind?: string }) {
  const signal = useSignal();
  if (!signal) return null;

  const { device, rate, exclusive, gain, volume, equalised, perfect } = signal;
  const stops = [
    [kind ?? "File", `${file.sample_rate / 1000} kHz`],
    gain !== 1 && ["ReplayGain", decibels(gain)],
    equalised && ["Equaliser", "On"],
    volume !== 1 && ["Volume", decibels(volume)],
    rate !== file.sample_rate && ["Resampled", `To ${rate / 1000} kHz`],
    [device, `${rate / 1000} kHz, ${exclusive ? "exclusive" : "shared"}`],
  ].filter((stop) => !!stop);

  return (
    <section className="flex flex-col gap-5">
      <h2 className={cn(LABEL, "text-amber-500")}>Path</h2>

      <ol className="ml-0.5 flex flex-col gap-4 pl-[calc(--spacing(5)+1px)]">
        {stops.map(([name, value]) => (
          // @hiaaryan: Each stop draws the line to the next, from its dot's middle to that
          // one's: the gap and the dot's drop further. So the line ends on the last dot.
          <li
            key={name}
            className={cn(
              "relative flex flex-col gap-1 before:absolute before:top-1.75 before:-bottom-5.75",
              "before:-left-[calc(--spacing(5)+1px)] before:w-px before:bg-foreground/15",
              "last:before:hidden",
            )}
          >
            {/* @hiaaryan: A dot on the line, as the ruler above marks the file's rate. */}
            <span
              className={cn(
                "wora-ts absolute top-1 -left-[calc(--spacing(5)+0.5px)] size-1.5 -translate-x-1/2 rounded-full",
                perfect ? "bg-amber-300" : "bg-foreground",
              )}
            />
            <span className={cn(LABEL, "flex gap-3 text-foreground/30")}>
              {name}
              {/* @hiaaryan: The verdict sits by the device, where the samples arrive. */}
              {name === device ? (
                <span
                  data-text="Bit-perfect"
                  className={perfect ? "wora-shimmer" : undefined}
                >
                  {perfect ? "Bit-perfect" : "Not bit-perfect"}
                </span>
              ) : null}
            </span>
            <span className="text-xs">{value}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

// @hiaaryan: The playing file as a plate: what it is, how fine it is, then all it carries.
export function Info() {
  const [path, setPath] = useState<string>();
  const [found, setFound] = useState<{
    details: Details;
    track: TrackMetadata;
  }>();

  useTauriEvent<{ path: string }>("track-change", (track) =>
    setPath(track.path),
  );

  // @hiaaryan: A window opened mid-song has heard no event, so it asks what is playing.
  useEffect(() => {
    void commands.queue().then((queue) => {
      if (queue.status === "ok")
        setPath((heard) => heard ?? queue.data.paths[queue.data.index]);
    });
  }, []);

  useEffect(() => {
    if (!path) return;

    let cancelled = false;

    void Promise.all([commands.details(path), commands.metadata(path)]).then(
      ([details, track]) => {
        if (!cancelled && details.status === "ok" && track.status === "ok")
          setFound({ details: details.data, track: track.data });
      },
    );

    return () => {
      cancelled = true;
    };
  }, [path]);

  if (!found) return <Notice>Play a song to see what its file holds.</Notice>;

  const { file, tags, cover } = found.track;

  // @hiaaryan: Said the way it is spoken, "24/96". A lossy file has no depth, so its bitrate.
  const bitrate = found.details.file.find(([name]) => name === "Audio Bitrate");
  const [figure, finer, unit] =
    file.lossless && file.bit_depth
      ? [file.bit_depth, file.sample_rate / 1000, "bit / kHz"]
      : [parseInt(bitrate?.[1] ?? "0"), undefined, "kbps"];

  return (
    <ScrollArea
      blur
      className="h-full w-full"
      viewportClassName="px-8 pt-20 pb-16"
      scrollbar={false}
    >
      {/* @hiaaryan: The album page's backdrop: the cover, blurred and faded out at the sides. */}
      {cover ? (
        <div
          key={cover}
          className="wora-dome pointer-events-none fixed inset-x-0 top-0 -z-10 aspect-2/1 animate-in overflow-hidden duration-500 fade-in-0"
        >
          <Image
            src={artSrc(cover)}
            alt=""
            aria-hidden
            fill
            loading="eager"
            // @hiaaryan: Grown by half from the bottom, so this taller band shows the same third
            // of the cover as the album page's, under the same share of blur.
            className="origin-bottom scale-150 object-cover object-bottom blur-[2.5vw]"
          />
        </div>
      ) : null}
      {/* @hiaaryan: Keyed, so each track fades in as a card does when it opens. */}
      <div
        key={file.path}
        className="flex animate-in flex-col gap-10 duration-500 fade-in-0"
      >
        <header className="flex items-start gap-5">
          <Cover src={cover} className="size-28 rounded-2xl" />
          {/* @hiaaryan: Set as the album page sets its own title, artist and details. */}
          <div className="flex min-w-0 flex-col gap-2">
            <h1 className="truncate text-xl">
              {tags?.title || file.path.split("/").pop()}
            </h1>
            <p className="truncate text-xs opacity-50">
              {tags?.artist || "Unknown Artist"}
            </p>
            <p className="font-mono text-xs opacity-30">
              {tags?.album.year ? `${tags.album.year} · ` : ""}
              {convertTime(file.duration)}
            </p>
          </div>
        </header>

        <div className="flex flex-col gap-3">
          <p className="font-mono text-6xl font-light tracking-tighter tabular-nums">
            {figure}
            {finer ? (
              <>
                <span className="text-foreground/25">/</span>
                {finer}
              </>
            ) : null}
          </p>
          <p className={cn(LABEL, "text-foreground/40")}>
            {unit} {/* @hiaaryan: Only hi-res is gold. */}
            <span className={file.hi_res ? "text-amber-300" : "text-amber-500"}>
              {quality(file)}
            </span>
          </p>
        </div>

        {/* @hiaaryan: The line runs on past both end ticks and fades: a rate can lie beyond. */}
        <div className="relative mx-8 mb-10 h-px">
          <span className="absolute -inset-x-8 inset-y-0 bg-foreground/15 mask-x-from-[calc(100%-2rem)]" />
          {/* @hiaaryan: A dot on the line at the file's rate, held half-way out when off it. */}
          <span
            className="absolute top-1/2 size-1.5 -translate-1/2 rounded-full bg-foreground"
            style={{
              left: `clamp(-1rem, ${percent(share(file.sample_rate))}, calc(100% + 1rem))`,
            }}
          />
          {/* @hiaaryan: Every tick the file's rate has reached glows. */}
          <Axis
            side="below"
            marks={LADDER}
            lit={Math.floor(share(file.sample_rate) * OCTAVES * PARTS) + 1}
          />
        </div>

        <Path
          file={file}
          kind={found.details.file.find(([name]) => name === "Format")?.[1]}
        />

        {(["tags", "file"] as const).map((section) =>
          found.details[section].length ? (
            <section key={section} className="flex flex-col gap-5">
              <h2 className={cn(LABEL, "text-amber-500")}>{section}</h2>

              <dl className="flex flex-col gap-4">
                {merged(found.details[section]).map(([name, value]) => (
                  <div key={name} className="flex flex-col gap-1">
                    {/* @hiaaryan: Tags come named as one word, "TrackTitle". */}
                    <dt className={cn(LABEL, "text-foreground/30")}>
                      {name.replace(/([a-z])([A-Z])/g, "$1 $2")}
                    </dt>
                    <dd
                      dir="auto"
                      className="line-clamp-4 text-xs wrap-anywhere"
                    >
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null,
        )}
      </div>
    </ScrollArea>
  );
}
