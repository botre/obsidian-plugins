import { QUALITIES, type Chord } from "./chords.ts";

/** A fingering on a guitar in standard tuning, low E first. Frets count from the nut, and -1 is muted. */
export interface Voicing {
  frets: number[];
  /** 1 is the index finger, 0 an open or muted string. */
  fingers?: number[];
  /** Frets held down by one finger across several strings. */
  barres: number[];
}

/** One position in @tombatossals/chords-db, where frets and barres count from `baseFret`. */
export interface Position {
  frets: number[];
  fingers?: number[];
  barres?: number[] | number;
  baseFret: number;
}

export type Database = Record<string, { suffix: string; positions: Position[] }[]>;

export const TUNING = [40, 45, 50, 55, 59, 64];

const KEYS = ["C", "Csharp", "D", "Eb", "E", "F", "Fsharp", "G", "Ab", "A", "Bb", "B"];
const BASSES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "Bb", "B"];

/** The MIDI pitches a voicing sounds, low to high. */
export const pitches = (voicing: Voicing) =>
  voicing.frets.flatMap((fret, string) => (fret < 0 ? [] : [TUNING[string] + fret]));

/** The fingerings for a chord: the database's when it has the chord, otherwise ones worked out here. */
export function voicings(database: Database, chord: Chord): Voicing[] {
  const suffix =
    chord.bass === undefined
      ? chord.quality
      : chord.quality === "major"
        ? `/${BASSES[chord.bass]}`
        : chord.quality === "minor"
          ? `m/${BASSES[chord.bass]}`
          : undefined;
  const entry = suffix && database[KEYS[chord.root]]?.find((c) => c.suffix === suffix);
  if (entry && entry.positions.length) return entry.positions.map(fromDatabase);
  return search(chord);
}

function fromDatabase(position: Position): Voicing {
  const shift = position.baseFret - 1;
  const barres = position.barres === undefined ? [] : [position.barres].flat();
  return {
    frets: position.frets.map((fret) => (fret > 0 ? fret + shift : fret)),
    fingers: position.fingers,
    barres: barres.map((fret) => fret + shift),
  };
}

/**
 * Finds playable fingerings by trying every four-fret window up the neck. A fingering must sound every tone
 * that is not optional, keep the bass lowest, mute only the low strings, and need at most four fingers,
 * where one finger may hold a barre across the lowest fret.
 */
export function search(chord: Chord, limit = 4): Voicing[] {
  const quality = QUALITIES[chord.quality];
  if (!quality) return [];
  const tones = new Set(quality.tones.map((t) => (t + chord.root) % 12));
  const bass = chord.bass ?? chord.root;
  tones.add(bass);
  const optional = new Set((quality.optional ?? []).map((t) => (t + chord.root) % 12));
  optional.delete(bass);
  const found: { voicing: Voicing; cost: number }[] = [];
  const seen = new Set<string>();

  for (let low = 1; low <= 10; low++) {
    const options = TUNING.map((open) => {
      const frets = [-1];
      for (let fret = low; fret < low + 4; fret++) if (tones.has((open + fret) % 12)) frets.push(fret);
      if (low <= 3 && tones.has(open % 12)) frets.push(0);
      return frets;
    });
    const frets: number[] = [];
    const walk = (string: number) => {
      if (string === 6) return consider([...frets], low);
      for (const fret of options[string]) {
        frets[string] = fret;
        walk(string + 1);
      }
    };
    walk(0);
  }

  function consider(frets: number[], low: number) {
    const first = frets.findIndex((f) => f >= 0);
    if (first < 0 || first > 2 || frets.slice(first).includes(-1)) return;
    const sounding = frets.slice(first);
    if ((TUNING[first] + frets[first]) % 12 !== bass) return;
    const heard = new Set(sounding.map((f, i) => (TUNING[first + i] + f) % 12));
    for (const tone of tones) if (!heard.has(tone) && !optional.has(tone)) return;
    if (!sounding.some((f) => f >= low)) return;
    const fretted = sounding.filter((f) => f > 0);
    const lowest = Math.min(...fretted);
    let barres: number[] = [];
    let fingers = fretted.length;
    if (fingers > 4) {
      // A barre covers its lowest fret on every string from its first to its last use.
      const from = frets.indexOf(lowest);
      const to = frets.lastIndexOf(lowest);
      if (frets.slice(from, to + 1).some((f) => f < lowest)) return;
      barres = [lowest];
      fingers = 1 + fretted.filter((f) => f > lowest).length;
      if (fingers > 4) return;
    }
    const key = frets.join(",");
    if (seen.has(key)) return;
    seen.add(key);
    const span = Math.max(...fretted) - lowest;
    const cost = lowest * 2 + span + fingers + (6 - sounding.length) * 1.5;
    found.push({ voicing: { frets, fingers: fingersFor(frets, barres), barres }, cost });
  }

  return found
    .sort((a, b) => a.cost - b.cost)
    .slice(0, limit)
    .map((f) => f.voicing);
}

/** Gives the barre the index finger and the other fretted notes the next fingers, low fret first. */
function fingersFor(frets: number[], barres: number[]) {
  const fingers = frets.map(() => 0);
  const barre = barres[0];
  let next = barre === undefined ? 1 : 2;
  const order = frets
    .map((fret, string) => ({ fret, string }))
    .filter(({ fret }) => fret > 0)
    .sort((a, b) => a.fret - b.fret || a.string - b.string);
  for (const { fret, string } of order) fingers[string] = fret === barre ? 1 : next++;
  return fingers;
}
