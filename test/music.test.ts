import assert from "node:assert/strict";
import test from "node:test";
import { scheduleNotes } from "../plugins/music/timing.ts";

test("resumes a chord at the new speed without replaying earlier notes", () => {
  const notes = [60, 64, 67, 72].map((pitch, i) => ({ pitch, start: [0, 1, 1, 2][i], duration: 1 }));
  assert.deepEqual(scheduleNotes(notes, 1, 0.5), [
    { pitch: 64, start: 0, duration: 2 },
    { pitch: 67, start: 0, duration: 2 },
    { pitch: 72, start: 2, duration: 2 },
  ]);
});

test("keeps a note at a rounded playback boundary without a negative delay", () => {
  assert.deepEqual(scheduleNotes([{ pitch: 60, start: 0.3, duration: 1 }], 0.1 + 0.2, 1), [
    { pitch: 60, start: 0, duration: 1 },
  ]);
});
