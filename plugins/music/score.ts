import type abcjsType from "abcjs";
import { play, stop } from "./synth";

const PLAY =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5.5v13a.5.5 0 0 0 .76.43l10.5-6.5a.5.5 0 0 0 0-.86L8.76 5.07A.5.5 0 0 0 8 5.5Z"/></svg>';
const STOP =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';

let active: (() => void) | undefined;

/** Renders a score and returns a function that silences it. */
export function mountScore(abcjs: typeof abcjsType, el: HTMLElement, source: string) {
  const root = document.createElement("div");
  root.className = "botre-score";
  const button = document.createElement("button");
  button.className = "botre-score-play";
  const paper = document.createElement("div");
  root.append(button, paper);
  el.append(root);

  let seconds = 1;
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
  seconds = tune.millisecondsPerMeasure() / 1000 / (meter.num / meter.den);
  const notes = sequence.tracks
    .flat()
    .filter((n: any) => n.cmd === "note")
    .map((n: any) => ({ pitch: n.pitch, start: n.start * seconds, duration: n.duration * seconds }));

  const clear = () => paper.querySelectorAll(".botre-now").forEach((n) => n.classList.remove("botre-now"));
  const timing = new abcjs.TimingCallbacks(tune, {
    eventCallback: (event: any) => {
      clear();
      if (!event) {
        halt();
        return;
      }
      event.elements?.flat().forEach((n: Element) => n.classList.add("botre-now"));
    },
  } as any);

  function show(playing: boolean) {
    root.classList.toggle("is-playing", playing);
    button.innerHTML = playing ? STOP : PLAY;
    button.setAttribute("aria-label", playing ? "Stop" : "Play");
  }
  function halt() {
    timing.stop();
    clear();
    show(false);
    if (active === halt) {
      active = undefined;
      stop();
    }
  }
  button.onclick = () => {
    if (active === halt) return halt();
    active?.();
    active = halt;
    play(notes);
    show(true);
    timing.start(0);
  };
  show(false);
  return halt;
}
