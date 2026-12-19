/** Keeps what starts at or after `start`, timed from there at the given speed. */
export function scheduleNotes<T extends { start: number; duration: number }>(
  notes: T[],
  start: number,
  speed: number,
): T[] {
  // The audio clock and score can differ by a fraction of a millisecond.
  return notes
    .filter((note) => note.start >= start - 0.001)
    .map((note) => ({
      ...note,
      start: Math.max(0, note.start - start) / speed,
      duration: note.duration / speed,
    }));
}
