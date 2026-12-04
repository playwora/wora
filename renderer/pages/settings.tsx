import React, { useEffect, useRef, useState } from "react";
import {
  IconArrowRight,
  IconBrandDiscord,
  IconBrandLastfm,
  IconCheck,
  IconExternalLink,
  IconLogout,
  IconRefresh,
  IconVolume,
  IconX,
} from "@tabler/icons-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Form, FormControl, FormField, FormItem, FormMessage } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import Spinner from "@/components/ui/spinner";
import { Avatar, AvatarImage } from "@/components/ui/avatar";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { connectLastFm, disconnectLastFm, getUserInfo } from "@/lib/lastfm";
import { coverUrl } from "@/lib/media";
import { REPLAYGAIN_KEY, readReplayGainMode } from "@/components/main/player";
import { openEqualizer, useEqSettings } from "@/components/main/equalizer";
import type { ReplayGainMode } from "@/lib/audioEngine";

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

const profileSchema = z.object({
  name: z.string().min(2, { message: "Username must be at least 2 characters long." }),
});

type Settings = {
  name: string;
  profilePicture: string | null;
  musicFolder: string;
  enableDiscordRpc?: boolean;
};

type LastFmSettings = {
  lastFmUsername: string | null;
  lastFmConnected: boolean;
  enableLastFm: boolean;
  scrobbleThreshold: number;
  lastFmApiKey: string | null;
  hasLastFmApiSecret: boolean;
};

type ScanProgress = {
  phase: "walking" | "reading" | "cleaning" | "done" | "error";
  processed?: number;
  total?: number;
  added?: number;
  updated?: number;
  removed?: number;
  error?: string;
};

const Card = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <div className={`wora-border rounded-2xl p-6 ${className}`}>{children}</div>
);

const SectionTitle = ({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) => (
  <div className="flex items-center gap-2">
    {icon}
    <h2 className="text-lg font-medium">{children}</h2>
  </div>
);

export default function SettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("/userPicture.png");
  const [pendingPicture, setPendingPicture] = useState<File | null>(null);

  const [stats, setStats] = useState<{ songs: number; albums: number; playlists: number } | null>(null);
  const [scan, setScan] = useState<ScanProgress | null>(null);
  const scanning = !!scan && scan.phase !== "done" && scan.phase !== "error";

  const [replayGain, setReplayGain] = useState<ReplayGainMode>("off");
  const [eq, setEq] = useEqSettings();
  const [artLookup, setArtLookup] = useState(true);
  const [artSearch, setArtSearch] = useState<{ done: number; total: number } | null>(null);

  const [lastFm, setLastFm] = useState<LastFmSettings | null>(null);
  const [lastFmUser, setLastFmUser] = useState<any>(null);
  const [apiKey, setApiKey] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [threshold, setThreshold] = useState(50);
  const [connecting, setConnecting] = useState(false);
  const connectAbort = useRef<AbortController | null>(null);

  const form = useForm<z.infer<typeof profileSchema>>({
    resolver: zodResolver(profileSchema),
    defaultValues: { name: "" },
  });

  const loadSettings = () =>
    window.ipc.invoke("getSettings").then((s: Settings) => {
      setSettings(s);
      setPreviewUrl(coverUrl(s?.profilePicture, "/userPicture.png"));
      form.reset({ name: s?.name || "" });
    });

  const loadStats = () => window.ipc.invoke("getLibraryStats").then(setStats);

  const loadLastFm = () =>
    window.ipc.invoke("getLastFmSettings").then((s: LastFmSettings) => {
      setLastFm(s);
      setApiKey(s?.lastFmApiKey || "");
      setThreshold(s?.scrobbleThreshold || 50);
      if (s?.lastFmConnected && s.lastFmUsername) {
        getUserInfo(s.lastFmUsername).then(setLastFmUser).catch(() => undefined);
      } else {
        setLastFmUser(null);
      }
    });

  useEffect(() => {
    loadSettings();
    loadStats();
    loadLastFm();
    setReplayGain(readReplayGainMode());

    const offProgress = window.ipc.on("library-scan-progress", (p: ScanProgress) => setScan(p));
    const offUpdated = window.ipc.on("library-updated", () => loadStats());
    const offLastFm = window.ipc.on("lastFmSettingsChanged", loadLastFm);
    window.ipc.invoke("artwork:getSettings").then((a) => setArtLookup(a?.onlineLookup !== false));
    const offArt = window.ipc.on("artwork-progress", (p: { done: number; total: number }) => setArtSearch(p));
    return () => {
      offArt();
      offProgress();
      offUpdated();
      offLastFm();
      connectAbort.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  /* ------------------------------ profile ------------------------------ */

  const saveProfile = async (data: z.infer<typeof profileSchema>) => {
    setSaving(true);
    try {
      let profilePicture = settings?.profilePicture ?? null;
      if (pendingPicture) {
        try {
          const buffer = await pendingPicture.arrayBuffer();
          profilePicture = await window.ipc.invoke("uploadProfilePicture", {
            name: pendingPicture.name,
            data: Array.from(new Uint8Array(buffer)),
          });
        } catch {
          notify(false, "Failed to upload profile picture. Keeping the existing one.");
        }
      }
      await window.ipc.invoke("updateSettings", { name: data.name, profilePicture });
      setPendingPicture(null);
      await loadSettings();
      toast.success("Your settings are updated.");
    } finally {
      setSaving(false);
    }
  };

  /* ------------------------------ library ------------------------------ */

  const rescan = async (force: boolean) => {
    setScan({ phase: "walking" });
    try {
      const result = await window.ipc.invoke("rescanLibrary", force);
      if (result) {
        notify(
          true,
          `Library updated: ${result.added} added, ${result.updated} updated, ${result.removed} removed.`,
        );
      }
    } catch {
      notify(false, "Library scan failed.");
      setScan(null);
    }
    loadStats();
  };

  const toggleArtLookup = async (onlineLookup: boolean) => {
    setArtLookup(onlineLookup);
    await window.ipc.invoke("artwork:setSettings", { onlineLookup });
  };

  const findMissingArt = async () => {
    setArtSearch({ done: 0, total: 0 });
    try {
      const res = await window.ipc.invoke("artwork:findMissing");
      if (res?.busy) return;
      const results: { status: string; artist: string; album: string }[] = res?.results || [];
      const saved = results.filter((r) => r.status === "saved");
      const notFound = results.filter((r) => r.status === "not-found" || r.status === "error");
      if (!results.length) notify(true, "Every album already has cover art.");
      else
        notify(
          true,
          `Found ${saved.length} cover${saved.length === 1 ? "" : "s"}.` +
            (notFound.length
              ? ` Nothing found for ${notFound
                  .slice(0, 3)
                  .map((r) => `${r.artist} - ${r.album}`)
                  .join(", ")}${notFound.length > 3 ? ` and ${notFound.length - 3} more` : ""}.`
              : ""),
        );
    } catch {
      notify(false, "Cover art lookup failed.");
    } finally {
      setArtSearch(null);
      loadStats();
    }
  };

  const changeFolder = async () => {
    try {
      const result = await window.ipc.invoke("scanLibrary");
      if (result?.canceled) return;
      notify(true, "Your music folder is updated.");
      loadSettings();
      loadStats();
    } catch {
      notify(false, "Couldn't change the music folder.");
    }
  };

  /* ------------------------------ playback ----------------------------- */

  const changeReplayGain = (mode: ReplayGainMode) => {
    setReplayGain(mode);
    localStorage.setItem(REPLAYGAIN_KEY, mode);
    window.dispatchEvent(new Event("wora:replaygain-changed"));
  };

  const toggleDiscord = async (enabled: boolean) => {
    setSettings((s) => (s ? { ...s, enableDiscordRpc: enabled } : s));
    await window.ipc.invoke("updateSettings", { enableDiscordRpc: enabled });
  };

  /* ------------------------------ Last.fm ------------------------------ */

  const saveApiCredentials = async () => {
    const data: Record<string, string | null> = { lastFmApiKey: apiKey.trim() || null };
    if (apiSecret.trim()) data.lastFmApiSecret = apiSecret.trim();
    const ok = await window.ipc.invoke("updateLastFmSettings", data);
    setApiSecret("");
    await loadLastFm();
    notify(!!ok, ok ? "Last.fm API credentials saved." : "Couldn't save credentials.");
  };

  const connect = async () => {
    setConnecting(true);
    connectAbort.current = new AbortController();
    try {
      const username = await connectLastFm({ signal: connectAbort.current.signal });
      notify(true, `Connected to Last.fm as ${username}.`);
      await loadLastFm();
    } catch (err: any) {
      if (err?.message !== "Cancelled") notify(false, err?.message || "Couldn't connect to Last.fm.");
    } finally {
      setConnecting(false);
    }
  };

  const disconnect = async () => {
    await disconnectLastFm();
    await loadLastFm();
    notify(true, "Disconnected from Last.fm.");
  };

  const updateLastFmPrefs = async (patch: { enableLastFm?: boolean; scrobbleThreshold?: number }) => {
    const ok = await window.ipc.invoke("updateLastFmSettings", patch);
    if (ok) setLastFm((s) => (s ? { ...s, ...patch } : s));
    else notify(false, "Failed to update Last.fm settings.");
  };

  const hasCredentials = !!lastFm?.lastFmApiKey && !!lastFm?.hasLastFmApiSecret;

  /* ------------------------------- render ------------------------------ */

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col">
        <div className="mt-4 text-lg leading-6 font-medium">Settings</div>
        <div className="opacity-50">You&apos;re on your own here.</div>
      </div>

      <div className="flex w-full items-stretch gap-8">
        {/* Profile */}
        <Card className="w-2/5">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(saveProfile)} className="flex h-full flex-col justify-between gap-6 text-xs">
              <div className="flex w-full items-center gap-4">
                <Label className="wora-transition w-fit cursor-pointer hover:opacity-50" htmlFor="profilePicture">
                  <Avatar className="h-20 w-20">
                    <AvatarImage src={previewUrl} />
                  </Avatar>
                </Label>
                <input
                  id="profilePicture"
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      setPendingPicture(file);
                      setPreviewUrl(URL.createObjectURL(file));
                    }
                  }}
                />
                <div className="flex flex-col">
                  <p className="text-sm font-medium">{settings?.name || "Wora User"}</p>
                  <p className="opacity-50">A great listener of music.</p>
                </div>
              </div>
              <div className="flex w-full items-center gap-2">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem className="w-full">
                      <FormControl>
                        <Input placeholder="A username would be great." {...field} />
                      </FormControl>
                      <FormMessage className="text-xs" />
                    </FormItem>
                  )}
                />
                <Button className="w-fit justify-between text-xs" type="submit" disabled={saving}>
                  Save
                  {saving ? <Spinner className="h-3.5 w-3.5" /> : <IconArrowRight stroke={2} className="h-3.5 w-3.5" />}
                </Button>
              </div>
            </form>
          </Form>
        </Card>

        {/* Library */}
        <Card className="flex w-3/5 flex-col justify-between gap-6 text-xs">
          <div className="mt-2 flex w-full justify-around">
            {(["songs", "albums", "playlists"] as const).map((k) => (
              <div key={k} className="flex flex-col items-center gap-2 capitalize">
                {k}
                <p className="text-xl font-medium tabular-nums">{stats ? stats[k] : "–"}</p>
              </div>
            ))}
          </div>

          {scan && (
            <div className="flex flex-col gap-1">
              <div className="h-1 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                <div
                  className="h-full bg-black transition-all dark:bg-white"
                  style={{
                    width:
                      scan.phase === "done"
                        ? "100%"
                        : scan.phase === "reading" && scan.total
                          ? `${Math.round(((scan.processed || 0) / scan.total) * 100)}%`
                          : "5%",
                  }}
                />
              </div>
              <p className="opacity-50">
                {scan.phase === "walking" && "Looking for music files…"}
                {scan.phase === "reading" && `Reading tags: ${scan.processed ?? 0} / ${scan.total ?? 0}`}
                {scan.phase === "cleaning" && "Cleaning up…"}
                {scan.phase === "done" &&
                  `Up to date. ${scan.added ?? 0} added, ${scan.updated ?? 0} updated, ${scan.removed ?? 0} removed.`}
                {scan.phase === "error" && (scan.error || "Scan failed")}
              </p>
            </div>
          )}

          <div className="flex w-full items-center gap-2">
            <Input value={settings?.musicFolder || ""} className="w-full" disabled readOnly />
            <Button
              className="w-fit text-xs text-nowrap"
              onClick={() => rescan(false)}
              disabled={scanning}
              title="Rescan for new, changed and removed files"
            >
              {scanning ? <Spinner className="h-3.5 w-3.5" /> : <IconRefresh stroke={2} className="h-3.5 w-3.5" />}
            </Button>
            <Button
              variant="outline"
              className="w-fit text-xs text-nowrap"
              onClick={() => rescan(true)}
              disabled={scanning}
              title="Re-read the tags of every file"
            >
              Full Rescan
            </Button>
            <Button className="w-fit justify-between text-xs text-nowrap" onClick={changeFolder} disabled={scanning}>
              Change Folder
              <IconArrowRight stroke={2} className="h-3.5 w-3.5" />
            </Button>
          </div>
        </Card>
      </div>

      {/* Playback */}
      <div className="flex w-full flex-col gap-4">
        <SectionTitle icon={<IconVolume stroke={2} size={20} />}>Playback</SectionTitle>
        <Card className="flex flex-col gap-6 text-xs">
          <div className="flex items-center justify-between gap-8">
            <div className="flex flex-col">
              <p className="text-sm font-medium">ReplayGain</p>
              <p className="opacity-50">
                Even out loudness using ReplayGain tags. &quot;Album&quot; keeps the dynamics between tracks of an album.
              </p>
            </div>
            <div className="w-40">
              <Select value={replayGain} onValueChange={(v) => changeReplayGain(v as ReplayGainMode)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="off">Off</SelectItem>
                  <SelectItem value="track">Track</SelectItem>
                  <SelectItem value="album">Album</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-8">
            <div className="flex flex-col">
              <p className="text-sm font-medium">MusicBrainz lookups</p>
              <p className="opacity-50">
                Fetch missing cover art (saved as cover.jpg in the album folder), and pick the official spelling when the
                same artist is tagged differently, like &quot;HOLY FAWN&quot; and &quot;Holy Fawn&quot;. Sends only
                artist and album names. When off, the spelling most of your tracks use wins.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Switch checked={artLookup} onCheckedChange={toggleArtLookup} />
              <Button
                variant="outline"
                className="w-fit text-xs text-nowrap"
                onClick={findMissingArt}
                disabled={!!artSearch}
                title="Look up cover art for albums in your library that have none"
              >
                {artSearch ? (
                  <>
                    <Spinner className="h-3.5 w-3.5" />
                    {artSearch.total ? `${artSearch.done} / ${artSearch.total}` : "Checking…"}
                  </>
                ) : (
                  "Find missing covers"
                )}
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-8">
            <div className="flex flex-col">
              <p className="text-sm font-medium">Equalizer</p>
              <p className="opacity-50">
                {eq.enabled
                  ? `On: ${eq.preset ?? "Custom"}, ${eq.bands.length} bands, preamp ${eq.preamp.toFixed(1)} dB.`
                  : "Off."}{" "}
                Parametric EQ with AutoEQ / Equalizer APO import. Also in the player bar.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Switch checked={eq.enabled} onCheckedChange={(enabled) => setEq({ ...eq, enabled })} />
              <Button variant="outline" className="w-fit text-xs" onClick={openEqualizer}>
                Open
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-8">
            <div className="flex items-center gap-3">
              <IconBrandDiscord stroke={2} size={18} />
              <div className="flex flex-col">
                <p className="text-sm font-medium">Discord status</p>
                <p className="opacity-50">
                  Show what you&apos;re listening to on Discord. Looks up cover art on MusicBrainz.
                </p>
              </div>
            </div>
            <Switch checked={settings?.enableDiscordRpc !== false} onCheckedChange={toggleDiscord} />
          </div>
        </Card>
      </div>

      {/* Last.fm */}
      <div className="flex w-full flex-col gap-4">
        <SectionTitle icon={<IconBrandLastfm stroke={2} size={20} className="text-red-500" />}>
          Last.fm
        </SectionTitle>

        <Card className="flex flex-col gap-6 text-xs">
          {lastFm?.lastFmConnected ? (
            <>
              <div className="flex items-center justify-between">
                <div className="flex flex-col">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium">Connected as {lastFm.lastFmUsername}</p>
                    {lastFmUser?.image?.[1]?.["#text"] && (
                      <Avatar className="h-6 w-6">
                        <AvatarImage src={lastFmUser.image[1]["#text"]} />
                      </Avatar>
                    )}
                  </div>
                  <a
                    href={`https://www.last.fm/user/${encodeURIComponent(lastFm.lastFmUsername || "")}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 text-red-500 hover:underline"
                  >
                    View profile{lastFmUser ? ` (${Number(lastFmUser.playcount || 0).toLocaleString()} scrobbles)` : ""}
                  </a>
                </div>
                <div className="flex items-center gap-3">
                  <Button type="button" variant="outline" onClick={disconnect} className="flex items-center gap-1">
                    <IconLogout stroke={2} size={14} />
                    Disconnect
                  </Button>
                  <Switch
                    checked={lastFm.enableLastFm}
                    onCheckedChange={(v) => updateLastFmPrefs({ enableLastFm: v })}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <p>Scrobble after {threshold}% of a track (or 4 minutes, whichever comes first)</p>
                <Slider
                  value={[threshold]}
                  min={50}
                  max={100}
                  step={1}
                  onValueChange={(v) => setThreshold(v[0])}
                  onValueCommit={(v) => updateLastFmPrefs({ scrobbleThreshold: v[0] })}
                />
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-col gap-1">
                <p className="text-sm font-medium">Connect to Last.fm</p>
                <p className="opacity-50">
                  Wora talks to Last.fm directly with your own free API account, and you sign in on last.fm, so your
                  password never goes through Wora.{" "}
                  <a
                    href="https://www.last.fm/api/account/create"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-red-500 hover:underline"
                  >
                    Create an API account <IconExternalLink size={12} />
                  </a>
                </p>
              </div>

              <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-3">
                <div className="flex flex-col gap-1">
                  <Label className="text-xs">API key</Label>
                  <Input value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="API key" />
                </div>
                <div className="flex flex-col gap-1">
                  <Label className="text-xs">Shared secret</Label>
                  <Input
                    type="password"
                    value={apiSecret}
                    onChange={(e) => setApiSecret(e.target.value)}
                    placeholder={lastFm?.hasLastFmApiSecret ? "•••••••• (saved)" : "Shared secret"}
                  />
                </div>
                <Button
                  variant="outline"
                  className="text-xs"
                  onClick={saveApiCredentials}
                  disabled={!apiKey.trim() && !apiSecret.trim()}
                >
                  Save
                </Button>
              </div>

              <div className="flex items-center justify-end gap-2">
                {connecting && (
                  <>
                    <span className="opacity-50">Approve Wora in the browser window that opened…</span>
                    <Button variant="outline" className="text-xs" onClick={() => connectAbort.current?.abort()}>
                      Cancel
                    </Button>
                  </>
                )}
                <Button className="text-xs" onClick={connect} disabled={!hasCredentials || connecting}>
                  {connecting ? <Spinner className="h-3.5 w-3.5" /> : <IconBrandLastfm size={14} />}
                  Connect with Last.fm
                </Button>
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
