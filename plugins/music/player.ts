import { now, stop } from "./synth";

const PLAY =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5.5v13a.5.5 0 0 0 .76.43l10.5-6.5a.5.5 0 0 0 0-.86L8.76 5.07A.5.5 0 0 0 8 5.5Z"/></svg>';
const STOP =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
const LOOP =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>';
const SPEEDS = [1, 0.75, 0.5, 1.25, 1.5];

/** Only one block plays at a time. */
let active: (() => void) | undefined;

/** Stops whichever block is playing. */
export const silence = () => active?.();

export interface Track {
  /** The length in seconds at normal speed. */
  total: number;
  /** Plays from `from` seconds at a speed, now or queued at `at` on the audio clock, and returns when it starts. */
  schedule(from: number, speed: number, at?: number): number;
  /** Lights what sounds at a position in seconds, or nothing. */
  light(position: number | undefined): void;
}

export interface Speed {
  text(speed: number): string;
  label(speed: number): string;
}

/** Adds play, loop and speed buttons to `root`, and returns a function that silences the track. */
export function mountControls(
  root: HTMLElement,
  track: Track,
  speedText: Speed = { text: (s) => `${s}×`, label: (s) => `Speed: ${s * 100}%` },
) {
  const controls = document.createElement("div");
  controls.className = "botre-score-controls";
  const addButton = (name: string) => {
    const el = document.createElement("button");
    el.className = `botre-score-button botre-score-${name}`;
    controls.append(el);
    return el;
  };
  const playButton = addButton("play");
  const loopButton = addButton("loop");
  const speedButton = addButton("speed");
  root.prepend(controls);

  let loop = false;
  let speed = 1;
  // The music was at `from` when the audio clock read `origin`.
  let from = 0;
  let origin = 0;
  let next: number | undefined;
  let frame = 0;

  const position = () => Math.max(from, from + (now() - origin) * speed);

  function start(at: number) {
    cancelAnimationFrame(frame);
    from = at;
    origin = track.schedule(at, speed);
    next = undefined;
    track.light(undefined);
    follow();
  }
  function follow() {
    const finish = origin + (track.total - from) / speed;
    // Queue the next round early, so there is no gap.
    if (loop && next === undefined && finish - now() < 0.2) next = track.schedule(0, speed, finish);
    if (now() >= finish) {
      if (next === undefined) return halt();
      from = 0;
      origin = next;
      next = undefined;
    }
    track.light(position());
    frame = requestAnimationFrame(follow);
  }
  function show(playing: boolean) {
    root.classList.toggle("is-playing", playing);
    playButton.innerHTML = playing ? STOP : PLAY;
    playButton.setAttribute("aria-label", playing ? "Stop" : "Play");
  }
  function halt() {
    cancelAnimationFrame(frame);
    track.light(undefined);
    show(false);
    if (active === halt) {
      active = undefined;
      stop();
    }
  }
  playButton.onclick = () => {
    if (active === halt) return halt();
    active?.();
    active = halt;
    show(true);
    start(0);
  };

  loopButton.innerHTML = LOOP;
  loopButton.setAttribute("aria-label", "Loop");
  loopButton.setAttribute("aria-pressed", "false");
  loopButton.onclick = () => {
    loop = !loop;
    loopButton.setAttribute("aria-pressed", String(loop));
    // The next round may already be queued, and starting over from here drops it.
    if (!loop && next !== undefined) start(position());
  };
  const showSpeed = () => {
    speedButton.textContent = speedText.text(speed);
    speedButton.setAttribute("aria-label", speedText.label(speed));
    speedButton.classList.toggle("is-changed", speed !== 1);
  };
  speedButton.onclick = () => {
    // Only a block that plays needs the audio clock, so a silent one does not start it.
    const at = active === halt ? position() : undefined;
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    showSpeed();
    if (at !== undefined) start(Math.min(at, track.total));
  };
  showSpeed();
  show(false);
  return halt;
}
