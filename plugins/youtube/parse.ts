/** What to play: a video, a playlist, or a video inside a playlist. */
export interface Video {
  id: string | null;
  list: string | null;
  /** Where to start, in seconds. */
  start: number;
}

const ID = /^[\w-]{11}$/;
const HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

/** Reads a YouTube address. Anything else gives null. */
export function parseVideo(address: string): Video | null {
  let url: URL;
  try {
    url = new URL(address.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);
  let id: string | null = null;
  if (host === "youtu.be" || host === "www.youtu.be") id = parts[0] ?? null;
  else if (!HOSTS.has(host)) return null;
  else if (parts[0] === "watch") id = url.searchParams.get("v");
  else if (["shorts", "embed", "live", "v", "e"].includes(parts[0])) id = parts[1] ?? null;
  else if (parts[0] !== "playlist") return null;
  if (id === "videoseries") id = null;
  if (id !== null && !ID.test(id)) return null;
  const list = url.searchParams.get("list");
  if (!id && !list) return null;
  const hash = new URLSearchParams(url.hash.slice(1));
  const time = url.searchParams.get("t") ?? url.searchParams.get("start") ?? hash.get("t");
  return { id, list, start: parseTime(time) };
}

const isText = (value: unknown): value is string | null => value === null || typeof value === "string";

/** Reads a video saved in a pane's state, which may come from an older version of the plugin. */
export function readVideo(value: unknown): Video | null {
  if (typeof value !== "object" || value === null) return null;
  const id: unknown = Reflect.get(value, "id");
  const list: unknown = Reflect.get(value, "list");
  const start: unknown = Reflect.get(value, "start");
  if (!isText(id) || !isText(list) || (!id && !list) || (id !== null && !ID.test(id))) return null;
  return { id, list, start: typeof start === "number" && start > 0 ? start : 0 };
}

/** Reads `90`, `90s`, `1m30s`, `1h2m3s` or `1:30` as seconds. Anything else is 0. */
export function parseTime(text: string | null): number {
  if (!text) return 0;
  if (/^\d+(\.\d+)?s?$/.test(text)) return Math.floor(parseFloat(text));
  const units = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(text);
  if (units) return Number(units[1] ?? 0) * 3600 + Number(units[2] ?? 0) * 60 + Number(units[3] ?? 0);
  if (/^\d+(:\d{1,2}){1,2}$/.test(text))
    return text.split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
  return 0;
}

/** The address of the player, which needs no account and sets no cookies until playback. */
export function embedUrl(video: Video): string {
  const params = new URLSearchParams({ rel: "0", playsinline: "1" });
  if (video.list) params.set("list", video.list);
  if (video.start) params.set("start", String(video.start));
  return `https://www.youtube-nocookie.com/embed/${video.id ?? "videoseries"}?${params}`;
}

/** The address of the same video on youtube.com, for the browser. */
export function watchUrl(video: Video, at = video.start): string {
  const params = new URLSearchParams();
  if (video.id) params.set("v", video.id);
  if (video.list) params.set("list", video.list);
  if (at) params.set("t", `${Math.floor(at)}s`);
  return `https://www.youtube.com/${video.id ? "watch" : "playlist"}?${params}`;
}

export interface Link {
  url: string;
  from: number;
  to: number;
}

const MARKDOWN = /\[(?:[^\]\\]|\\.)*\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const BARE = /https?:\/\/[^\s<>()[\]]+(?:\([^\s<>()]*\)[^\s<>()[\]]*)*/g;

/** Every link in a line of Markdown, with where it starts and ends. */
export function findLinks(line: string): Link[] {
  const links: Link[] = [];
  for (const m of line.matchAll(MARKDOWN))
    links.push({ url: m[1], from: m.index, to: m.index + m[0].length });
  for (const m of line.matchAll(BARE)) {
    const from = m.index;
    if (links.some((link) => from >= link.from && from < link.to)) continue;
    // A full stop or comma after a bare address belongs to the sentence.
    const url = m[0].replace(/[.,;:!?'"*_~]+$/, "");
    links.push({ url, from, to: from + url.length });
  }
  return links.sort((a, b) => a.from - b.from);
}

/** The YouTube video whose link covers a column of the line. With `loose`, also the only one on the line. */
export function videoAt(line: string, column: number, loose = false): Video | null {
  const videos = findLinks(line).flatMap((link) => {
    const video = parseVideo(link.url);
    return video ? [{ link, video }] : [];
  });
  const hit = videos.find(({ link }) => column >= link.from && column <= link.to);
  return (hit ?? (loose && videos.length === 1 ? videos[0] : undefined))?.video ?? null;
}

/** Shows seconds as `1:05` or `1:02:05`. */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
