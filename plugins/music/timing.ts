/** The last of a sorted list to have started at a position in seconds, or -1 when nothing plays. */
export function lastStarted(items: { start: number }[], position: number | undefined): number {
  // The light may run a few milliseconds ahead of the audio clock.
  return position === undefined ? -1 : items.findLastIndex((item) => item.start <= position + 0.005);
}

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
