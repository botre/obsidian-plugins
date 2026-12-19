import { chords } from "@tombatossals/chords-db/lib/guitar.json";
import { parseSheet, timeline, type Cell, type Chord } from "./chords.ts";
import { diagram } from "./diagram.ts";
import type { mountControls, silence } from "./player.ts";
import type { Strum, strum } from "./synth.ts";
import { scheduleNotes } from "./timing.ts";
import { pitches, voicings, type Database, type Voicing } from "./voicing.ts";

const NEXT =
  '<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>';

/** What a sheet shares with the scores in main.js: the audio, and only one block playing at a time. */
export interface Stage {
  mountControls: typeof mountControls;
  silence: typeof silence;
  strum: typeof strum;
  /** The shape picked for each chord, which `save` keeps. */
  shapes: Record<string, number>;
  save(): void;
}

interface View {
  shape: HTMLButtonElement;
  foot: HTMLElement;
  count: HTMLElement;
}

const database: Database = chords;
// Notes repeat their chords, so each one is worked out and drawn once.
const found = new Map<string, Voicing[]>();
const drawn = new Map<Voicing | string, Element>();
/** Every diagram on screen by chord, so that a new pick shows in every note. */
const views = new Map<string, Set<View>>();

const keyOf = (chord: Chord) => `${chord.root}:${chord.quality}:${chord.bass ?? ""}`;

function shapesOf(chord: Chord) {
  const key = keyOf(chord);
  let all = found.get(key);
  if (!all) found.set(key, (all = voicings(database, chord)));
  return all;
}

/** Copying a drawing is faster than reading its SVG again. */
function copy(key: Voicing | string, svg: () => string) {
  let el = drawn.get(key);
  if (!el) {
    const box = document.createElement("div");
    box.innerHTML = svg();
    el = box.firstElementChild!;
    drawn.set(key, el);
  }
  return el.cloneNode(true);
}

function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, cls: string, text?: string) {
  const el = document.createElement(tag);
  el.className = cls;
  if (text !== undefined) el.textContent = text;
  parent.append(el);
  return el;
}

/** Renders a chord sheet and returns a function that silences it. */
export function mountChords(stage: Stage, el: HTMLElement, source: string) {
  const sheet = parseSheet(source);
  const root = add(el, "div", "botre-chords");
  const body = add(root, "div", "botre-chords-body");
  const cards: HTMLElement[] = [];
  const cells: { cell: Cell; el: HTMLElement }[][] = [];
  const shown: [string, View][] = [];

  const index = (key: string, all: Voicing[]) => (stage.shapes[key] ?? 0) % all.length;
  /** What a chord sounds, low string first. A name with no chord sounds its root alone. */
  const sound = (cell: Cell) => {
    const all = cell.chord ? shapesOf(cell.chord) : [];
    if (cell.chord && all.length) return pitches(all[index(keyOf(cell.chord), all)]);
    return cell.root === undefined ? [] : [40 + ((cell.root + 8) % 12)];
  };
  const show = (key: string, all: Voicing[], view: View) => {
    const at = index(key, all);
    view.shape.replaceChildren(
      copy(all[at], () => diagram(all[at])),
      view.foot,
    );
    view.count.textContent = `${at + 1}/${all.length}`;
  };

  for (const section of sheet.sections) {
    if (section.label) add(body, "div", "botre-chords-label", section.label);
    for (const row of section.rows) {
      const line = add(body, "div", "botre-chords-row");
      for (const slot of row) {
        const card = add(line, "div", "botre-chords-slot");
        const inner = add(card, "div", "botre-chords-cells");
        const own: { cell: Cell; el: HTMLElement }[] = [];
        cards.push(card);
        cells.push(own);
        // A click on the card plays its chords, and one on a diagram changes the shape instead.
        card.onclick = (event) => {
          if (!(event.target instanceof Element) || event.target.closest(".botre-chords-shape")) return;
          const cell = event.target.closest(".botre-chords-cell");
          const one = own.find((c) => c.el === cell);
          audition(one ? [one.cell] : slot.cells, one ? 1.6 : 1.6 / slot.cells.length);
        };
        for (const cell of slot.cells) {
          const cellEl = add(inner, "div", "botre-chords-cell");
          own.push({ cell, el: cellEl });
          const name = add(cellEl, "button", "botre-chords-name", cell.text);
          name.setAttribute("aria-label", cell.text === "?" ? "Unknown chord" : `Play ${cell.text}`);
          const all = cell.chord ? shapesOf(cell.chord) : [];
          if (!cell.chord || !all.length) {
            cellEl.classList.add(cell.text === "?" ? "is-unknown" : "is-text");
            add(cellEl, "div", "botre-chords-empty");
            continue;
          }
          const key = keyOf(cell.chord);
          const shape = add(cellEl, "button", "botre-chords-shape");
          const foot = add(shape, "div", "botre-chords-count");
          const view = { shape, foot, count: add(foot, "span", "") };
          if (all.length > 1) {
            shape.setAttribute("aria-label", `Next shape for ${cell.text}`);
            add(foot, "span", "botre-chords-next").append(copy(NEXT, () => NEXT));
          } else {
            shape.disabled = true;
            foot.classList.add("is-single");
          }
          shape.onclick = (event) => {
            stage.shapes[key] = (index(key, all) + (event.shiftKey ? -1 : 1) + all.length) % all.length;
            stage.save();
            for (const other of views.get(key) ?? []) show(key, all, other);
          };
          show(key, all, view);
          shown.push([key, view]);
          let same = views.get(key);
          if (!same) views.set(key, (same = new Set()));
          same.add(view);
        }
        for (const note of slot.notes) add(card, "div", "botre-chords-note", note);
      }
    }
  }
  if (!cells.length) add(body, "div", "botre-chords-label", "No chords yet");

  const times = timeline(sheet);
  const total = times.length ? times[times.length - 1].start + times[times.length - 1].duration : 0;
  const strums = (from: number, speed: number) =>
    scheduleNotes(times, from, speed).map((t): Strum => ({
      pitches: sound(cells[t.slot][t.cell].cell),
      start: t.start,
      duration: t.duration,
    }));
  /** Plays chords alone, one after the other, for a number of seconds each. */
  function audition(list: Cell[], seconds: number) {
    stage.silence();
    stage.strum(list.map((cell, i) => ({ pitches: sound(cell), start: i * seconds, duration: seconds })));
  }

  let lit = -1;
  const light = (on: boolean) => {
    const time = times[lit];
    if (!time) return;
    cards[time.slot].classList.toggle("botre-now", on);
    cells[time.slot][time.cell].el.classList.toggle("botre-now", on);
  };
  const halt = stage.mountControls(
    root,
    {
      total,
      schedule: (from, speed, at) => stage.strum(strums(from, speed), at),
      light(position) {
        const now = position === undefined ? -1 : times.findLastIndex((t) => t.start <= position + 0.005);
        if (now === lit) return;
        light(false);
        lit = now;
        light(true);
      },
    },
    {
      text: (speed) => String(Math.round(sheet.tempo * speed)),
      label: (speed) => `Tempo: ${Math.round(sheet.tempo * speed)} beats a minute`,
    },
  );
  return () => {
    halt();
    for (const [key, view] of shown) views.get(key)?.delete(view);
  };
}
