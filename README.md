> [!IMPORTANT]  
> There is a migrated version which is being built with tauri (rust 🦀). During this time contributions to this repo are severely limited and only critical fixes would be merged. Please join our [Discord](https://discord.gg/CrAbAYMGCe) to follow updates on the new version.

<p align="center">
  <img src="https://github.com/playwora/wora/blob/main/renderer/public/github/Header.png?raw=true" alt="Wora Logo" />
</p>

<p align="center">
  <a href="https://github.com/playwora/wora"><img alt="GitHub Actions Workflow Status" src="https://img.shields.io/github/actions/workflow/status/playwora/wora/release.yml"></a>
  <a href="https://github.com/playwora/wora"><img src="https://img.shields.io/github/last-commit/playwora/wora/main?commit" alt="Last Commit" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/playwora/wora?license" alt="License" /></a>
  <a href="https://discord.gg/CrAbAYMGCe"><img src="https://dcbadge.limes.pink/api/server/https://discord.gg/CrAbAYMGCe?style=flat" alt="Discord" /></a>
  <a href="https://github.com/playwora/wora/stargazers"><img src="https://img.shields.io/github/stars/playwora/wora?style=flat&stars" alt="GitHub Stars" /></a>
  <a href="https://github.com/playwora/wora/network"><img src="https://img.shields.io/github/forks/playwora/wora?style=flat&forks" alt="GitHub Forks" /></a>
  <a href="https://github.com/playwora/wora/releases"><img alt="GitHub Downloads" src="https://img.shields.io/github/downloads/playwora/wora/total?style=flat"></a>
</p>

## ⭐️ Description

**Wora** is a beautiful player for audiophiles. An open-source lossless music player app that lets you organize and play your favorite tracks seamlessly. With Wora, you can:

- Create and manage playlists 🎉
- Stream FLACs, WAVs apart from regular music extensions 🎧
- Quick play using command menu ⌨️
- View synced and unsynced lyrics 💬
- Admire the beautiful UI ✨

<p align="center">
  <img src="https://github.com/playwora/wora/blob/main/renderer/public/github/Home%20Page.png?raw=true" alt="Screenshot 1" />
  <img src="https://github.com/playwora/wora/blob/main/renderer/public/github/Search%20Console.png?raw=true" alt="Screenshot 2" />
  <img src="https://github.com/playwora/wora/blob/main/renderer/public/github/Album%20Page.png?raw=true" alt="Screenshot 3" />
  <img src="https://github.com/playwora/wora/blob/main/renderer/public/github/Synced%20Lyrics.png?raw=true" alt="Screenshot 4" />
</p>

## 🚀 Getting Started

A bit simpler process would be to download the latest build through [here](https://github.com/playwora/wora/releases/). But if you want to fiddle around, then please follow the below steps which would help you get started. If you encounter any issues, support is available through our discord server 🛠️

<a href="https://discord.gg/CrAbAYMGCe"><img src="https://dcbadge.limes.pink/api/server/https://discord.gg/CrAbAYMGCe?style=flat" alt="Discord" /></a>

### 〽️ Prerequisites

- [Node.js](https://nodejs.org/) v22.12 or higher (with npm)
- [Git](https://git-scm.com/) for obvious reasons
- Xcode Command Line Tools (macOS) or a C++ toolchain, in case `better-sqlite3` has to be compiled for Electron

### 👾 Installation

1. **Clone the repository:**

   ```sh
   git clone https://github.com/playwora/wora.git
   cd wora
   ```

2. **Install the dependencies:**

   ```sh
   npm install
   ```

3. **Start the application:**

   ```sh
   npm run dev
   ```

   Development builds keep their data in a separate `wora (development)` folder, so they never touch the library of an installed copy of Wora.

4. **Build the application**

   ```sh
   npm run build
   ```

### 🎤 Artist Names

Tags often spell one artist several ways, such as `HOLY FAWN` and `Holy Fawn`, or `Iver, Bon` and `Bon Iver`. After each scan, Wora merges those spellings into one artist. It asks MusicBrainz whether the albums belong to the same artist, and uses the name MusicBrainz has, which follows how the artist officially writes it. If the albums turn out to belong to different MusicBrainz artists, they stay separate. Offline, or with lookups turned off, the spelling most of your tracks use wins. Your files and folders aren't changed.

### ⌨️ Keyboard Shortcuts

| Action | macOS | Windows / Linux |
| --- | --- | --- |
| Play / pause | <kbd>Space</kbd> | <kbd>Space</kbd> |
| Next / previous track | <kbd>⌘</kbd> + <kbd>→</kbd> / <kbd>←</kbd> | <kbd>Ctrl</kbd> + <kbd>→</kbd> / <kbd>←</kbd> |
| Seek ±5 seconds | <kbd>→</kbd> / <kbd>←</kbd> | <kbd>→</kbd> / <kbd>←</kbd> |
| Volume up / down | <kbd>⌘</kbd> + <kbd>↑</kbd> / <kbd>↓</kbd> | <kbd>Ctrl</kbd> + <kbd>↑</kbd> / <kbd>↓</kbd> |
| Mute | <kbd>M</kbd> | <kbd>M</kbd> |
| Shuffle | <kbd>⌥</kbd> + <kbd>S</kbd> | <kbd>Ctrl</kbd> + <kbd>S</kbd> |
| Repeat (off → all → one) | <kbd>⌥</kbd> + <kbd>R</kbd> | <kbd>Ctrl</kbd> + <kbd>R</kbd> |
| Favourite current track | <kbd>⌥</kbd> + <kbd>⇧</kbd> + <kbd>B</kbd> | <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>B</kbd> |

### 🎚️ Equalizer

Open the equalizer from the sliders button in the player bar, or from **Settings → Playback**. It's a parametric EQ with up to 20 bands: peak, low/high shelf, low/high pass and notch.

- Built-in presets, and you can save your own.
- **Import** or **Paste** an [AutoEQ](https://autoeq.app) / Equalizer APO `ParametricEQ.txt` for headphone correction. **Copy** exports the current EQ in the same format.
- Drag the dots on the graph to move bands, and scroll on a dot to change its width. A warning appears when the bands boost enough to clip, and **Auto** sets a preamp that prevents it.
- Until you first turn the EQ on, audio plays exactly as before. Once it's on, playback runs through Web Audio at your output device's sample rate.

### 📥 Importing Downloads

The **Import** page moves finished downloads into your library as `Artist/Album (Year)/NN - Title.ext`. It looks for a `Soulseek Downloads` folder inside your music folder, or another folder you choose. That folder is never scanned into the library itself.

- Artist, album, year and track numbers come from the file tags. When tags are missing they're guessed from folder and file names and flagged for you to check. Soulseek's `complete/<username>/` folders are never mistaken for artist names.
- Existing artist and album folders are reused even if the name is written differently. `Protest the Hero` files go into an existing `Protest The Hero` folder, `Bon Iver` into `Iver, Bon`, and `The Buried` into `Buried, The`.
- Tracks added to an album that's already in your library are named like the files already there, e.g. `01. Title` or `Artist - Album - 01 Title`. A track the album already has is left in the downloads folder instead of being added twice.
- Albums with missing track numbers (often still downloading) and guessed names aren't selected by default. Files in `downloading/` are skipped.
- The same album downloaded in pieces is merged into one, whether the pieces came from different users, from different folders, or as a loose single-track download. That covers the old Soulseek client's `complete/<user>/` folders and Nicotine+'s layout.
- If a track was downloaded more than once, the best copy is kept, ranked lossless first, then bit depth, sample rate and bitrate. You can pick a different copy. The others, plus download folders left with only `.log`/`.cue`/cover files, are moved to the Trash.
- Cover images move into the album folder as `cover.jpg`. That includes a cover saved loose at the top of the downloads folder, which Nicotine+ does for single-folder downloads, when it's clear which album it belongs to. Albums with no image and no embedded art get their cover from [Cover Art Archive](https://coverartarchive.org) after importing. You can turn that off under **Settings → Playback → MusicBrainz lookups**, where **Find missing covers** also fills in albums already in your library.
- Nothing is overwritten. Emptied download folders are cleaned up, and the **Undo** button moves the most recent import back. The page also lists your last 10 imported albums, showing where each one came from and where it went.

### 🎧 Last.fm

Wora scrobbles directly to Last.fm using your own (free) API account, so your password never passes through Wora or a third-party server:

1. Create an API account at [last.fm/api/account/create](https://www.last.fm/api/account/create). The callback URL can be left empty.
2. In Wora, open **Settings → Last.fm**, paste the API key and shared secret, and click **Save**.
3. Click **Connect with Last.fm** and approve Wora in the browser window that opens.

Scrobbles are queued on disk and retried automatically if you're offline.

## 🤝 Contributing

Contributions are always welcome! Please read the [Contributing Guide](CONTRIBUTING.md) to learn about the process and how to submit your contributions.

1. Fork the repository
2. Create a new branch (`git checkout -b feature-branch`)
3. Commit your changes (`git commit -am 'Add new feature'`)
4. Push to the branch (`git push origin feature-branch`)
5. Create a new Pull Request

## 💬 Join the Community

Join our [Discord server](https://discord.gg/CrAbAYMGCe) to connect with other users and developers.

<a href="https://discord.gg/CrAbAYMGCe"><img src="https://dcbadge.limes.pink/api/server/https://discord.gg/CrAbAYMGCe?style=flat" alt="Discord"></a>

---

<br />
<a href="https://vercel.com/oss">
  <img alt="Vercel OSS Program" src="https://vercel.com/oss/program-badge.svg" />
</a>
<br />
<br />

MIT License. Made with ❤️ by [hiaaryan](https://github.com/hiaaryan) and contributors.
