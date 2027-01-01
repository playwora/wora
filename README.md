<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="128" alt="Wora" />
</p>

<h1 align="center">Wora</h1>

<p align="center">A beautiful player for audiophiles.</p>

<p align="center">
  <a href="https://github.com/playwora/wora/actions/workflows/release.yml"><img alt="Release" src="https://img.shields.io/github/actions/workflow/status/playwora/wora/release.yml"></a>
  <a href="https://github.com/playwora/wora/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/playwora/wora/total?style=flat"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/github/license/playwora/wora"></a>
  <a href="https://discord.gg/CrAbAYMGCe"><img alt="Discord" src="https://dcbadge.limes.pink/api/server/https://discord.gg/CrAbAYMGCe?style=flat"></a>
  <a href="https://github.com/playwora/wora/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/playwora/wora?style=flat"></a>
</p>

## ⭐️ What it is

**Wora** is an open-source music player for the files you own. It plays them
untouched, shows you what is actually in them, and looks good doing it.

This is the new Wora, rewritten from the ground up in Rust with
[Tauri](https://tauri.app). The Electron app it replaces lives on the
[`old`](https://github.com/playwora/wora/tree/old) branch.

- **Bit-perfect playback** 🎧 Exclusive mode hands your DAC the samples as they
  are in the file, and switches its sample rate to match each track.
- **Lossless and the rest** FLAC, ALAC, WAV, AIFF, AAC, MP3 and Ogg Vorbis.
- **Lyrics that follow the voice** 💬 Word-synced, line-synced or plain, from
  [LRCLIB](https://lrclib.net), with a full-screen view.
- **Wora Scope** A live spectrogram, oscilloscope, spectrum and peak meter,
  which also measures where a track's treble really ends.
- **Library audit** Finds lossless files that were once lossy, hi-res files
  that were upsampled, padded bit depth, clipping and crushed masters.
- **Signal path** Every step between the file and your output, and whether
  anything touched the samples on the way.
- **Equalizer and ReplayGain** Ten bands, and levelling from a track's tags or
  from the audit's own measurement.
- **A queue you can handle** Queue whole albums and playlists, drag to reorder,
  and go back through what has played.
- **Playlists, search and the small things** ⌨️ `Ctrl`/`Cmd` + `F` to search,
  media keys, several music folders watched for changes, Discord presence.

## 🚀 Download

Get the latest build from [Releases](https://github.com/playwora/wora/releases).

Builds are for **macOS on Apple silicon** for now. Windows and Linux builds
will follow.

The app is not notarised by Apple yet, so macOS may say it is damaged or from
an unidentified developer. After moving it to Applications, run this once:

```sh
xattr -cr /Applications/wora.app
```

## 🛠️ Build it yourself

You need [Bun](https://bun.sh) 1.3, [Rust](https://rustup.rs) 1.89 or newer,
and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your
system.

Wora's icons are [Hugeicons Pro](https://hugeicons.com), which install from a
private registry. Put your own licence key in a `.env` file before installing:

```sh
echo "HUGEICONS_KEY=your-key" > .env
```

Then:

```sh
git clone https://github.com/playwora/wora.git
cd wora
bun install
bun tauri dev
```

`bun tauri build` makes a release bundle for the system you are on.

## 🤝 Contributing

Contributions are welcome. The [Contributing Guide](CONTRIBUTING.md) covers the
setup, the checks a change has to pass and how to send it. Please also read the
[Code of Conduct](CODE_OF_CONDUCT.md).

## 💬 Community

Join the [Discord server](https://discord.gg/CrAbAYMGCe) to follow along, ask
for help or show what you are listening to.

---

<br />
<a href="https://vercel.com/oss">
  <img alt="Vercel OSS Program" src="https://vercel.com/oss/program-badge.svg" />
</a>
<br />
<br />

[GPL-3.0](LICENSE). Made with ❤️ by [hiaaryan](https://github.com/hiaaryan) and contributors.
