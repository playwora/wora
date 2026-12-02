import Database from "better-sqlite3";
import { app } from "electron";
import path from "path";

export const sqlite = new Database(
  path.join(app.getPath("userData"), "wora.db"),
);

// WAL gives much better read concurrency while a library scan is writing.
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("synchronous = NORMAL");

const columnNames = (table: string): Set<string> =>
  new Set(
    (sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[])
      .map((c) => c.name),
  );

const addColumns = (table: string, defs: Record<string, string>) => {
  const existing = columnNames(table);
  for (const [name, type] of Object.entries(defs)) {
    if (!existing.has(name)) {
      sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
    }
  }
};

/**
 * Ordered schema migrations. Each entry runs once, tracked via
 * `PRAGMA user_version`. Migrations must be idempotent because databases
 * created by older Wora releases may already contain some of these columns.
 */
const migrations: Array<() => void> = [
  // 1: original tables
  () => {
    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        id INTEGER PRIMARY KEY,
        name TEXT,
        profilePicture TEXT,
        musicFolder TEXT
      );
      CREATE TABLE IF NOT EXISTS albums (
        id INTEGER PRIMARY KEY,
        name TEXT,
        artist TEXT,
        year INTEGER,
        cover TEXT
      );
      CREATE TABLE IF NOT EXISTS songs (
        id INTEGER PRIMARY KEY,
        filePath TEXT,
        name TEXT,
        artist TEXT,
        duration INTEGER,
        albumId INTEGER,
        FOREIGN KEY (albumId) REFERENCES albums(id)
      );
      CREATE TABLE IF NOT EXISTS playlists (
        id INTEGER PRIMARY KEY,
        name TEXT,
        description TEXT,
        cover TEXT
      );
      CREATE TABLE IF NOT EXISTS playlistSongs (
        playlistId INTEGER,
        songId INTEGER,
        FOREIGN KEY (playlistId) REFERENCES playlists(id),
        FOREIGN KEY (songId) REFERENCES songs(id)
      );
    `);
  },

  // 2: Last.fm settings (previously added ad hoc at startup)
  () => {
    addColumns("settings", {
      lastFmUsername: "TEXT",
      lastFmSessionKey: "TEXT",
      enableLastFm: "INTEGER DEFAULT 0",
      scrobbleThreshold: "INTEGER DEFAULT 50",
    });
  },

  // 3: richer track metadata, album identity, indexes, new settings
  () => {
    addColumns("songs", {
      trackNumber: "INTEGER",
      discNumber: "INTEGER",
      genre: "TEXT",
      codec: "TEXT",
      sampleRate: "INTEGER",
      bitDepth: "INTEGER",
      bitrate: "INTEGER",
      lossless: "INTEGER",
      replayGainTrack: "REAL",
      replayGainTrackPeak: "REAL",
      replayGainAlbum: "REAL",
      replayGainAlbumPeak: "REAL",
      fileSize: "INTEGER",
      // NULL mtime forces the next scan to re-read every file so the new
      // columns (and corrected album grouping) get populated.
      mtime: "REAL",
    });
    addColumns("albums", {
      folder: "TEXT",
    });
    addColumns("settings", {
      enableDiscordRpc: "INTEGER DEFAULT 1",
      lastFmApiKey: "TEXT",
      lastFmApiSecret: "TEXT",
    });

    // Remove duplicate song rows (same file indexed twice) before adding a
    // unique index. Keep the oldest row so playlist links stay valid.
    sqlite.exec(`
      UPDATE playlistSongs SET songId = (
        SELECT MIN(s2.id) FROM songs s1 JOIN songs s2 ON s1.filePath = s2.filePath
        WHERE s1.id = playlistSongs.songId
      ) WHERE songId IN (SELECT id FROM songs);
      DELETE FROM songs WHERE id NOT IN (
        SELECT MIN(id) FROM songs GROUP BY filePath
      );
      DELETE FROM playlistSongs WHERE rowid NOT IN (
        SELECT MIN(rowid) FROM playlistSongs GROUP BY playlistId, songId
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_songs_filePath ON songs(filePath);
      CREATE INDEX IF NOT EXISTS idx_songs_albumId ON songs(albumId);
      CREATE INDEX IF NOT EXISTS idx_songs_artist ON songs(artist);
      CREATE INDEX IF NOT EXISTS idx_songs_name ON songs(name);
      CREATE INDEX IF NOT EXISTS idx_albums_name_artist ON albums(name, artist);
      CREATE INDEX IF NOT EXISTS idx_albums_artist ON albums(artist);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_playlistSongs_unique
        ON playlistSongs(playlistId, songId);
      CREATE INDEX IF NOT EXISTS idx_playlistSongs_songId ON playlistSongs(songId);

      UPDATE songs SET mtime = NULL;
    `);
  },
];

export const initDatabase = async () => {
  const current = sqlite.pragma("user_version", { simple: true }) as number;

  for (let version = current; version < migrations.length; version++) {
    const migrate = sqlite.transaction(() => {
      migrations[version]();
      sqlite.pragma(`user_version = ${version + 1}`);
    });
    migrate();
    console.log(`Database migrated to schema version ${version + 1}`);
  }
};
