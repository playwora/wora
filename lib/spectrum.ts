// @hiaaryan: Frames in one reading, which is what the backend keeps: about a tenth of a second.
export const SIZE = 4096;

const HALF = SIZE / 2;

// @hiaaryan: Treble that ends under this many hertz is an encoder's doing, not the music's.
export const LOSSY = 19500;

// @hiaaryan: The loudness that counts as none, in decibels below full scale.
export const FLOOR = -90;

// @hiaaryan: From the bottom of hearing, or one step of the reading if coarser, to half the rate.
export const span = (rate: number) => [Math.max(20, rate / SIZE), rate / 2];

const turn = (index: number) => (2 * Math.PI * index) / SIZE;

const WINDOW = Float32Array.from(
  { length: SIZE },
  (_, index) => 0.5 - 0.5 * Math.cos(turn(index)),
);
const COS = Float32Array.from({ length: HALF }, (_, index) =>
  Math.cos(turn(index)),
);
const SIN = Float32Array.from({ length: HALF }, (_, index) =>
  Math.sin(turn(index)),
);

// @hiaaryan: Where each sample starts out: its index with the bits read backwards.
const SWAPPED = Uint16Array.from({ length: SIZE }, (_, index) => {
  let swapped = 0;
  for (let bit = 1, from = index; bit < SIZE; bit <<= 1, from >>= 1) {
    swapped = (swapped << 1) | (from & 1);
  }
  return swapped;
});

const real = new Float32Array(SIZE);
const imaginary = new Float32Array(SIZE);

// @hiaaryan: How loud each pitch is, 0 to 1 at full scale, one entry per `rate / SIZE` hertz.
export function analyse(sound: Float32Array, levels: Float32Array) {
  // @hiaaryan: Faded in and out at the ends, or the cut itself reads as a click of noise.
  for (let index = 0; index < SIZE; index++) {
    real[SWAPPED[index]] = sound[index] * WINDOW[index];
  }
  imaginary.fill(0);

  for (let size = 2; size <= SIZE; size *= 2) {
    const half = size / 2;
    const step = SIZE / size;

    for (let start = 0; start < SIZE; start += size) {
      for (let low = start, at = 0; low < start + half; low++, at += step) {
        const high = low + half;
        const re = real[high] * COS[at] + imaginary[high] * SIN[at];
        const im = imaginary[high] * COS[at] - real[high] * SIN[at];

        real[high] = real[low] - re;
        imaginary[high] = imaginary[low] - im;
        real[low] += re;
        imaginary[low] += im;
      }
    }
  }

  // @hiaaryan: A full-scale tone comes out as `SIZE / 4` after the fade, so that is 0 dB.
  for (let index = 0; index < HALF; index++) {
    const size = Math.hypot(real[index], imaginary[index]) / (SIZE / 4);
    levels[index] = Math.max(0, 1 - (20 * Math.log10(size + 1e-9)) / FLOOR);
  }
}

// @hiaaryan: Gathered into bands that each span the same musical distance, one per entry of `into`.
export function gather(levels: Float32Array, rate: number, into: Float32Array) {
  const [low, high] = span(rate);
  let from = (low * SIZE) / rate;

  for (let band = 0; band < into.length; band++) {
    const to =
      ((low * SIZE) / rate) * (high / low) ** ((band + 1) / into.length);
    const middle = (from + to) / 2;
    const below = Math.floor(middle);

    // @hiaaryan: A low band is narrower than a step and reads between two; a high one shows its
    // loudest.
    let level =
      levels[below] + (levels[below + 1] - levels[below]) * (middle - below);
    for (let index = Math.ceil(from); index < to; index++) {
      level = Math.max(level, levels[index]);
    }

    // @hiaaryan: Not a number at the very top, where there is no next step to read towards.
    into[band] = level || 0;
    from = to;
  }
}
