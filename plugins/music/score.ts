import { scheduleNotes } from "./timing";
import type abcjsType from "abcjs";
import { mountControls, silence } from "./player";
import { play, type Note } from "./synth";

/** Renders a score and returns a function that silences it. */
export function mountScore(abcjs: typeof abcjsType, el: HTMLElement, source: string) {
  const root = document.createElement("div");
  root.className = "botre-score";
  const paper = document.createElement("div");
  root.append(paper);
  el.append(root);

  const [tune] = abcjs.renderAbc(paper, source, {
    add_classes: true,
    responsive: "resize",
    staffwidth: 600,
    paddingtop: 4,
    paddingbottom: 4,
    selectionColor: "currentColor",
    clickListener: (note) => {
      if (!note.midiPitches) return;
      silence();
      play(note.midiPitches.map((p) => ({ pitch: p.pitch, start: 0, duration: 0.5 })));
    },
  });
  const sequence = tune.setUpAudio({});
  const meter = tune.getMeterFraction();
  const seconds = tune.millisecondsPerMeasure() / 1000 / (meter.num / (meter.den ?? 4));
  const notes: Note[] = sequence.tracks
    .flat()
    .filter((n) => n.cmd === "note")
    .map((n) => ({ pitch: n.pitch, start: n.start * seconds, duration: n.duration * seconds }));

  const clear = () => paper.querySelectorAll(".botre-now").forEach((n) => n.classList.remove("botre-now"));
  tune.setTiming();
  if (!("noteTimings" in tune) || !Array.isArray(tune.noteTimings)) throw new Error("Missing score timing");
  const events: abcjsType.NoteTimingEvent[] = tune.noteTimings;
  const timings: { at: number; elements: Element[] }[] = events
    .filter((event) => event.type === "event")
    .map((event) => ({ at: event.milliseconds / 1000, elements: event.elements?.flat() ?? [] }));
  const ends = (events.find((event) => event.type === "end")?.milliseconds ?? 0) / 1000;
  let lit = -1;

  return mountControls(root, {
    total: ends || Math.max(0, ...notes.map((n) => n.start + n.duration)),
    schedule: (from, speed, at) => play(scheduleNotes(notes, from, speed), at),
    light(position) {
      const current =
        position === undefined ? -1 : timings.findLastIndex((event) => event.at <= position + 0.005);
      if (current === lit) return;
      lit = current;
      clear();
      timings[current]?.elements.forEach((n) => n.classList.add("botre-now"));
    },
  });
}
