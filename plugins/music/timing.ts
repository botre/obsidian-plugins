import type { Note } from "./synth";

export function scheduleNotes(notes: Note[], start: number, speed: number): Note[] {
  // The audio clock and score can differ by a fraction of a millisecond.
  return notes
    .filter((note) => note.start >= start - 0.001)
    .map((note) => ({
      pitch: note.pitch,
      start: Math.max(0, note.start - start) / speed,
      duration: note.duration / speed,
    }));
}
