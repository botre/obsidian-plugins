import type abcjsType from "abcjs";
import { now, play, stop, type Note } from "./synth";

const PLAY =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5.5v13a.5.5 0 0 0 .76.43l10.5-6.5a.5.5 0 0 0 0-.86L8.76 5.07A.5.5 0 0 0 8 5.5Z"/></svg>';
const STOP =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
const LOOP =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>';
const SPEEDS = [1, 0.75, 0.5, 1.25, 1.5];

let active: (() => void) | undefined;

/** Renders a score and returns a function that silences it. */
export function mountScore(abcjs: typeof abcjsType, el: HTMLElement, source: string) {
  const root = document.createElement("div");
  root.className = "botre-score";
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
  const paper = document.createElement("div");
  root.append(controls, paper);
  el.append(root);

  // The library's types lag behind what it returns.
  const [tune] = abcjs.renderAbc(paper, source, {
    add_classes: true,
    responsive: "resize",
    staffwidth: 600,
    paddingtop: 4,
    paddingbottom: 4,
    selectionColor: "currentColor",
    clickListener: (note: any) => {
      if (!note.midiPitches) return;
      halt();
      play(note.midiPitches.map((p: any) => ({ pitch: p.pitch, start: 0, duration: 0.5 })));
    },
  } as any) as any[];
  const sequence = tune.setUpAudio({});
  const meter = tune.getMeterFraction();
  const seconds = tune.millisecondsPerMeasure() / 1000 / (meter.num / meter.den);
  const notes: Note[] = sequence.tracks
    .flat()
    .filter((n: any) => n.cmd === "note")
    .map((n: any) => ({ pitch: n.pitch, start: n.start * seconds, duration: n.duration * seconds }));

  const clear = () => paper.querySelectorAll(".botre-now").forEach((n) => n.classList.remove("botre-now"));
  tune.setTiming();
  const timings: { at: number; elements: Element[] }[] = tune.noteTimings
    .filter((event: any) => event.type === "event")
    .map((event: any) => ({ at: event.milliseconds / 1000, elements: event.elements?.flat() ?? [] }));
  const ends = tune.noteTimings.find((event: any) => event.type === "end")?.milliseconds / 1000;
  const total = ends || Math.max(0, ...notes.map((n) => n.start + n.duration));

  let loop = false;
  let speed = 1;
  // The music was at `from` when the audio clock read `origin`.
  let from = 0;
  let origin = 0;
  let next: number | undefined;
  let frame = 0;
  let lit = -1;

  const position = () => Math.max(from, from + (now() - origin) * speed);
  const schedule = (start: number, at?: number) =>
    play(
      notes
        .filter((note) => note.start >= start - 0.001)
        .map((note) => ({
          pitch: note.pitch,
          start: (note.start - start) / speed,
          duration: note.duration / speed,
        })),
      at,
    );

  function start(at: number) {
    cancelAnimationFrame(frame);
    from = at;
    origin = schedule(at);
    next = undefined;
    lit = -1;
    follow();
  }
  function follow() {
    const finish = origin + (total - from) / speed;
    // Queue the next round early, so there is no gap.
    if (loop && next === undefined && finish - now() < 0.2) next = schedule(0, finish);
    if (now() >= finish) {
      if (next === undefined) return halt();
      from = 0;
      origin = next;
      next = undefined;
    }
    const at = position();
    const current = timings.findLastIndex((event) => event.at <= at + 0.005);
    if (current !== lit) {
      lit = current;
      clear();
      timings[current]?.elements.forEach((n) => n.classList.add("botre-now"));
    }
    frame = requestAnimationFrame(follow);
  }
  function show(playing: boolean) {
    root.classList.toggle("is-playing", playing);
    playButton.innerHTML = playing ? STOP : PLAY;
    playButton.setAttribute("aria-label", playing ? "Stop" : "Play");
  }
  function halt() {
    cancelAnimationFrame(frame);
    clear();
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
    speedButton.textContent = `${speed}×`;
    speedButton.setAttribute("aria-label", `Speed: ${speed * 100}%`);
    speedButton.classList.toggle("is-changed", speed !== 1);
  };
  speedButton.onclick = () => {
    const at = position();
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    showSpeed();
    if (active === halt) start(Math.min(at, total));
  };
  showSpeed();
  show(false);
  return halt;
}
