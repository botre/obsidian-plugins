/** Lines that the player page logs to talk to the plugin start with this. */
export const PREFIX = "botre-youtube:";

/** What the player page tells the plugin. */
export interface State {
  time: number;
  rate: number;
  paused: boolean;
  a: number | null;
  b: number | null;
  error: string | null;
}

export type Message = { kind: "state"; state: State } | { kind: "key"; key: string };

const isTime = (value: unknown) => value === null || typeof value === "number";

function isState(value: unknown): value is State {
  if (typeof value !== "object" || value === null) return false;
  const field = (name: keyof State): unknown => Reflect.get(value, name);
  return (
    typeof field("time") === "number" &&
    typeof field("rate") === "number" &&
    typeof field("paused") === "boolean" &&
    isTime(field("a")) &&
    isTime(field("b")) &&
    (field("error") === null || typeof field("error") === "string")
  );
}

/** Reads a line the player page logged, or returns null when it is not a message. */
export function readMessage(text: string): Message | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const kind: unknown = Reflect.get(value, "kind");
  const state: unknown = Reflect.get(value, "state");
  const key: unknown = Reflect.get(value, "key");
  if (kind === "state" && isState(state)) return { kind, state };
  if (kind === "key" && typeof key === "string") return { kind, key };
  return null;
}

/** The commands that the plugin can run in the player page. */
export interface Remote {
  play(): void;
  toggle(): void;
  seek(by: number): void;
  setRate(rate: number): void;
  setA(): void;
  setB(): void;
  clearLoop(): void;
  state(): State;
}

declare global {
  interface Window {
    /** The remote control, once the plugin has sent it to the player page. */
    botreYoutube?: Remote;
  }
}

/** The keys that the player page passes on. YouTube itself uses none of them. */
export const KEYS = ["h", "a", "b", "x"];

/**
 * Runs inside the YouTube player, which is another site, so it can use nothing from outside this function.
 * It is turned into text and sent to the player each time a page loads there.
 */
export function guest(prefix: string, keys: string[]) {
  type Player = HTMLElement & {
    playVideo?: () => void;
    pauseVideo?: () => void;
    getPlayerState?: () => number;
    setPlaybackRate?: (rate: number) => void;
    seekTo?: (seconds: number, allowSeekAhead: boolean) => void;
  };
  if (window.botreYoutube) return;
  const video = () => document.querySelector("video");
  const player = () => document.getElementById("movie_player") as Player | null;
  // The older player shows errors in the first, the newer one in the second.
  const errors = ".ytp-error-content-wrap-reason, .ytp-error, .interstitialViewModelTextTitle";
  let a: number | null = null;
  let b: number | null = null;
  let looping: number | undefined;
  let failed = false;
  const state = (): State => {
    const v = video();
    return {
      time: v?.currentTime ?? 0,
      rate: v?.playbackRate ?? 1,
      paused: v ? v.paused : true,
      a,
      b,
      error: document.querySelector<HTMLElement>(errors)?.innerText.trim() || null,
    };
  };
  const send = (message: Message) => console.log(prefix + JSON.stringify(message));
  const report = () => send({ kind: "state", state: state() });
  const seekTo = (t: number) => {
    const v = video();
    if (!v) return;
    const end = Number.isFinite(v.duration) ? v.duration : Infinity;
    v.currentTime = Math.min(Math.max(0, t), end);
  };
  // Checked often, since the video moves on between its own time updates and the loop should feel exact.
  const loopChanged = () => {
    clearInterval(looping);
    looping = undefined;
    if (a !== null && b !== null)
      looping = window.setInterval(() => {
        const v = video();
        if (v && a !== null && b !== null && v.currentTime >= b) seekTo(a);
      }, 50);
    report();
  };
  const remote: Remote = {
    play() {
      player()?.playVideo?.();
    },
    toggle() {
      const v = video();
      // Before the first play, the video element has nothing loaded, so ask the player instead.
      if (!v || !v.src) return remote.play();
      if (v.paused) void v.play();
      else v.pause();
    },
    seek(by) {
      seekTo((video()?.currentTime ?? 0) + by);
    },
    setRate(rate) {
      const p = player();
      if (p?.setPlaybackRate) p.setPlaybackRate(rate);
      const v = video();
      if (v && v.playbackRate !== rate) v.playbackRate = rate;
    },
    setA() {
      a = video()?.currentTime ?? 0;
      if (b !== null && b <= a) b = null;
      loopChanged();
    },
    setB() {
      const t = video()?.currentTime ?? 0;
      if (t <= (a ?? 0)) return;
      b = t;
      if (a === null) a = 0;
      seekTo(a);
      loopChanged();
    },
    clearLoop() {
      a = b = null;
      loopChanged();
    },
    state,
  };
  window.botreYoutube = remote;
  document.addEventListener("ratechange", report, true);
  document.addEventListener("play", report, true);
  document.addEventListener("pause", report, true);
  new MutationObserver(() => {
    if (failed === !!document.querySelector(errors)) return;
    failed = !failed;
    report();
  }).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener(
    "keydown",
    (event) => {
      const typing = event.target instanceof HTMLElement && event.target.isContentEditable;
      if (event.ctrlKey || event.metaKey || event.altKey || typing) return;
      if (!keys.includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "a") remote.setA();
      else if (event.key === "b") remote.setB();
      else if (event.key === "x") remote.clearLoop();
      else send({ kind: "key", key: event.key });
    },
    true,
  );
}
