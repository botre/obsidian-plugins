/** A chord name split into its parts. Pitch classes count semitones up from C. */
export interface Chord {
  root: number;
  /** A suffix in the chord database's spelling, such as `minor`, `7` or `m7b5`. */
  quality: string;
  /** The bass of a slash chord, when it differs from the root. */
  bass?: number;
}

/** One chord as written. `?` has neither root nor chord, and a name that cannot be read has only a root. */
export interface Cell {
  text: string;
  root?: number;
  chord?: Chord;
}

/** A chord slot: one chord, or several written as `A+B` that share its beats. */
export interface Slot {
  cells: Cell[];
  notes: string[];
}

export interface Section {
  label?: string;
  rows: Slot[][];
}

export interface Sheet {
  tempo: number;
  beats: number;
  sections: Section[];
}

/** Semitones above the root. Tones in `optional` may be left out of a fingering. */
export const QUALITIES: Record<string, { tones: number[]; optional?: number[] }> = {
  major: { tones: [0, 4, 7] },
  minor: { tones: [0, 3, 7] },
  dim: { tones: [0, 3, 6] },
  dim7: { tones: [0, 3, 6, 9] },
  aug: { tones: [0, 4, 8] },
  sus2: { tones: [0, 2, 7] },
  sus4: { tones: [0, 5, 7] },
  "7sus2": { tones: [0, 2, 7, 10], optional: [7] },
  "7sus4": { tones: [0, 5, 7, 10], optional: [7] },
  maj7sus4: { tones: [0, 5, 7, 11], optional: [7] },
  "6": { tones: [0, 4, 7, 9], optional: [7] },
  "69": { tones: [0, 4, 7, 9, 2], optional: [7] },
  "7": { tones: [0, 4, 7, 10], optional: [7] },
  "7b5": { tones: [0, 4, 6, 10] },
  aug7: { tones: [0, 4, 8, 10] },
  "9": { tones: [0, 4, 7, 10, 2], optional: [7] },
  "9b5": { tones: [0, 4, 6, 10, 2] },
  aug9: { tones: [0, 4, 8, 10, 2] },
  "7b9": { tones: [0, 4, 7, 10, 1], optional: [7] },
  "7#9": { tones: [0, 4, 7, 10, 3], optional: [7] },
  "11": { tones: [0, 4, 7, 10, 2, 5], optional: [7, 4, 2] },
  "9#11": { tones: [0, 4, 7, 10, 2, 6], optional: [7] },
  "13": { tones: [0, 4, 7, 10, 2, 5, 9], optional: [7, 2, 5] },
  maj7: { tones: [0, 4, 7, 11], optional: [7] },
  maj7b5: { tones: [0, 4, 6, 11] },
  "maj7#5": { tones: [0, 4, 8, 11] },
  maj9: { tones: [0, 4, 7, 11, 2], optional: [7] },
  maj11: { tones: [0, 4, 7, 11, 2, 5], optional: [7, 4, 2] },
  maj13: { tones: [0, 4, 7, 11, 2, 5, 9], optional: [7, 2, 5] },
  m6: { tones: [0, 3, 7, 9], optional: [7] },
  m69: { tones: [0, 3, 7, 9, 2], optional: [7] },
  m7: { tones: [0, 3, 7, 10], optional: [7] },
  m7b5: { tones: [0, 3, 6, 10] },
  m9: { tones: [0, 3, 7, 10, 2], optional: [7] },
  m11: { tones: [0, 3, 7, 10, 2, 5], optional: [7, 2] },
  mmaj7: { tones: [0, 3, 7, 11], optional: [7] },
  mmaj7b5: { tones: [0, 3, 6, 11] },
  mmaj9: { tones: [0, 3, 7, 11, 2], optional: [7] },
  mmaj11: { tones: [0, 3, 7, 11, 2, 5], optional: [7, 2] },
  add9: { tones: [0, 4, 7, 2] },
  madd9: { tones: [0, 3, 7, 2] },
};

/** Other ways to write a quality, after `♭` and `♯` become `b` and `#` and brackets go. */
const ALIASES: Record<string, string> = {
  "": "major",
  M: "major",
  maj: "major",
  m: "minor",
  min: "minor",
  "-": "minor",
  "°": "dim",
  o: "dim",
  "°7": "dim7",
  o7: "dim7",
  "+": "aug",
  "2": "sus2",
  "4": "sus4",
  sus: "sus4",
  "7sus": "7sus4",
  "74": "7sus4",
  "72": "7sus2",
  maj7sus: "maj7sus4",
  maj74: "maj7sus4",
  "6/9": "69",
  "7-5": "7b5",
  "7#5": "aug7",
  "+7": "aug7",
  "9#5": "aug9",
  "+9": "aug9",
  "7-9": "7b9",
  "7+9": "7#9",
  M7: "maj7",
  Δ: "maj7",
  Δ7: "maj7",
  M9: "maj9",
  M13: "maj13",
  min7: "m7",
  "-7": "m7",
  "m7-5": "m7b5",
  ø: "m7b5",
  ø7: "m7b5",
  min6: "m6",
  mM7: "mmaj7",
  "m/maj7": "mmaj7",
  minmaj7: "mmaj7",
  add2: "add9",
  "m6/9": "m69",
};

const LETTERS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const NAME = /^([A-G])([#b♯♭]?)(.*?)(?:\/([A-G])([#b♯♭]?))?$/;

const pitchClass = (letter: string, accidental: string) =>
  (LETTERS[letter] + (accidental === "#" || accidental === "♯" ? 1 : accidental ? -1 : 0) + 12) % 12;

function quality(text: string) {
  const plain = text.replace(/♭/g, "b").replace(/♯/g, "#").replace(/[()]/g, "");
  const lower = plain.replace(/^(Maj|Min|Dim|Aug|Sus|Add)/, (word) => word.toLowerCase());
  for (const name of [plain, lower]) {
    const found = QUALITIES[name] ? name : ALIASES[name];
    if (found) return found;
  }
}

/** Reads a chord name such as `Bm7(b5)` or `D/F#`. Returns only the root when the rest is unknown. */
export function parseCell(text: string): Cell {
  const match = NAME.exec(text);
  if (!match) return { text };
  const root = pitchClass(match[1], match[2]);
  const kind = quality(match[3]);
  // In a name it cannot read, such as `Cblues`, a `b` is more likely a letter than a flat.
  if (!kind) return { text, root: match[2] === "b" ? LETTERS[match[1]] : root };
  const chord: Chord = { root, quality: kind };
  if (match[4]) {
    const bass = pitchClass(match[4], match[5]);
    if (bass !== root) chord.bass = bass;
  }
  return { text, root, chord };
}

const HEADER = /^(tempo|beats)\s*:\s*(\d+(?:\.\d+)?)\s*$/i;
const TOKEN = /"([^"]*)"?|\S+/g;

/** Reads a `chords` block. */
export function parseSheet(source: string): Sheet {
  const sheet: Sheet = { tempo: 90, beats: 4, sections: [] };
  let section: Section | undefined;
  let last: Slot | undefined;
  let started = false;
  for (const raw of source.split("\n")) {
    let line = raw.trim();
    if (!line) continue;
    const header = HEADER.exec(line);
    if (header && !started) {
      const value = Number(header[2]);
      if (value > 0) sheet[header[1].toLowerCase() === "tempo" ? "tempo" : "beats"] = value;
      continue;
    }
    started = true;
    // A colon before any quote ends a section label.
    const colon = line.indexOf(":");
    const quote = line.indexOf('"');
    if (colon >= 0 && (quote < 0 || colon < quote)) {
      section = { label: line.slice(0, colon).trim(), rows: [] };
      sheet.sections.push(section);
      line = line.slice(colon + 1).trim();
      if (!line) continue;
    }
    if (!section) sheet.sections.push((section = { rows: [] }));
    const row: Slot[] = [];
    for (const [token, note] of line.matchAll(TOKEN)) {
      if (note !== undefined || token.startsWith('"')) {
        last?.notes.push((note ?? token.slice(1)).trim());
        continue;
      }
      if (token === "-") continue;
      // `C+` is augmented, so `+` splits a slot only before another chord.
      last = {
        cells: token.split(/\+(?=[A-G?])/).map((text) => (text === "?" ? { text } : parseCell(text))),
        notes: [],
      };
      row.push(last);
    }
    if (row.length) section.rows.push(row);
  }
  return sheet;
}

/** A chord as it sounds in the timeline, in seconds at normal speed. */
export interface Timed {
  slot: number;
  cell: number;
  start: number;
  duration: number;
}

/** Times every chord. Each slot lasts `beats`, shared by the chords written in it. */
export function timeline(sheet: Sheet): Timed[] {
  const slot = (sheet.beats * 60) / sheet.tempo;
  const slots = sheet.sections.flatMap((s) => s.rows.flat());
  return slots.flatMap((s, i) =>
    s.cells.map((_, cell) => ({
      slot: i,
      cell,
      start: i * slot + (cell * slot) / s.cells.length,
      duration: slot / s.cells.length,
    })),
  );
}
