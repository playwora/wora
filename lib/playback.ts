import { commands } from "@/bindings";

// @hiaaryan: Tracks queued after the one picked; each costs a decoder on the audio thread.
const QUEUE_AHEAD = 50;

// @hiaaryan: Replaces the queue with `tracks` from `index` on, the way both lists play.
export async function playFrom(
  tracks: { path: string | null }[],
  index: number,
) {
  const paths = tracks
    .slice(index, index + QUEUE_AHEAD)
    .map((track) => track.path)
    .filter((path): path is string => path !== null);

  if (paths.length > 0) await commands.replace(paths);
}
