# Changelog

Each release's section is what its page on GitHub says.

## 0.9.0

Wora has been rewritten from the ground up. The Electron app is gone; this one is Rust and Tauri. The old code stays on the `old` branch.

This build is for macOS on Apple silicon. Windows and Linux builds will follow.

### Sound

- **Exclusive mode.** Wora takes the output device for itself and sends the samples as they are in the file, switching the device's sample rate to match each track. A gold "Bit-perfect" mark shows when nothing is touching them.
- **ReplayGain**, from a track's tags or from Wora's own measurement.
- **A ten-band equalizer.**
- FLAC, ALAC, WAV, AIFF, AAC, MP3 and Ogg Vorbis.

### Lyrics

- **Word-synced lyrics** that light up with the voice and swell on held notes, falling back to line-synced and plain lyrics. Fetched from LRCLIB.
- Backing vocals in brackets are shown as captions above and below the line.
- Right-to-left lyrics read the right way round.
- **A full-screen view** with large lyrics, the cover and the controls.

### Seeing what you hear

- **Wora Scope**: a spectrogram, oscilloscope, spectrum and peak meter in a window of their own, with a marker where a track's treble really ends.
- **Wora Info**: every tag, the file's details, and the path the signal takes to your output.
- **Library audit**: finds lossless files that were once lossy, upsampled hi-res, padded bit depth, clipping and crushed masters.

### Library and queue

- Several music folders, watched for changes: new music appears without a restart.
- Queue a whole album or playlist, drag to reorder, remove what you do not want, and scroll back through what has played.
- Playlists and Favourites.
- Search from anywhere with `Ctrl`/`Cmd` + `F`.
- Media keys, the system's Now Playing, and Discord presence.

### Good to know

- The app is not notarised by Apple yet. If macOS says it is damaged, move it to Applications and run `xattr -cr /Applications/wora.app` once.
- Your old library and playlists are not carried over. Choose your music folders on first launch and Wora reads them again.
- Wora is now licensed under GPL-3.0.
