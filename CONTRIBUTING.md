## 🤝 Contributing to Wora

Thank you for thinking of contributing to **Wora**. This guide gets you from a
clone to a pull request.

## 🛠️ How it is built

Wora is a [Tauri 2](https://tauri.app) app.

- **`src-tauri/`** is the backend, in Rust: playback and exclusive output
  (`player.rs`), the library scan and audit (`library.rs`), and the commands
  the interface calls.
- **`app/`, `components/`, `lib/`** are the interface: Next.js as a static
  export, React, Tailwind and Base UI.
- **`lib/db/`** is the library database: SQLite through Drizzle. The schema is
  in `lib/db/schema`; after changing it, run `bun run build:db`.
- **`bindings.ts`** is generated from the Rust commands each time the app
  starts in development. Do not edit it by hand.

## 🚀 Setup

You need [Bun](https://bun.sh) 1.3, [Rust](https://rustup.rs) 1.89 or newer,
and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your
system.

The icons are [Hugeicons Pro](https://hugeicons.com), which install from a
private registry, so you need your own licence key in a `.env` file:

```sh
echo "HUGEICONS_KEY=your-key" > .env
```

Then fork the [repository](https://github.com/playwora/wora) and:

```sh
git clone https://github.com/your-username/wora.git
cd wora
bun install
bun tauri dev
```

## ✅ Before you open a pull request

A change has to pass these:

```sh
bun run lint
bunx tsc --noEmit
cd src-tauri && cargo fmt --check && cargo clippy
```

`bun run format` fixes formatting for you.

A few things we hold to:

- **Less code is better.** Reach for what is already in `lib/` and
  `components/ui/` before adding something new.
- **It runs on macOS, Windows and Linux.** Anything that touches the system
  goes through Tauri or a cross-platform crate.
- **Nothing snaps.** What appears, moves or leaves does so with the shared
  timings in `lib/motion.ts` and `app/globals.css`.
- **Comments say why**, briefly.

## 📬 Sending it

1. Create a branch: `git checkout -b my-change`
2. Commit with a message that says what changed.
3. Push it and open a pull request against `main`.

For anything large, open an issue or ask on
[Discord](https://discord.gg/CrAbAYMGCe) first, so nobody builds the same thing
twice.

By contributing you agree that your work is licensed under
[GPL-3.0](LICENSE), as the rest of Wora is.
