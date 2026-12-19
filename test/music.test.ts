import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, test } from "node:test";
import { parseCell, parseSheet, QUALITIES, timeline, type Chord } from "../plugins/music/chords.ts";
import { diagram } from "../plugins/music/diagram.ts";
import { pluck } from "../plugins/music/pluck.ts";
import { pitches, search, voicings, type Database, type Voicing } from "../plugins/music/voicing.ts";
import { readShapes } from "../plugins/music/shapes.ts";
import { lastStarted, scheduleNotes } from "../plugins/music/timing.ts";

describe("Music", () => {
  describe("playback", () => {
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

    test("lights what started last, a little ahead of the audio clock, and nothing when stopped", () => {
      const items = [{ start: 0 }, { start: 1 }, { start: 1 }, { start: 2 }];
      assert.equal(lastStarted(items, undefined), -1);
      assert.equal(lastStarted(items, 0), 0);
      assert.equal(lastStarted(items, 0.99), 0);
      assert.equal(lastStarted(items, 0.996), 2);
      assert.equal(lastStarted(items, 5), 3);
      assert.equal(lastStarted([{ start: 1 }], 0.5), -1);
    });
  });

  describe("chords", () => {
    const database: Database = createRequire(import.meta.url)(
      "@tombatossals/chords-db/lib/guitar.json",
    ).chords;

    const NAMES =
      "Am C G Em Fmaj7 Am7 E7 D Cmaj7 E B7 D7 F A7 Dm7 Dm A G7 D9 G6 C7 Emaj7sus Em7 D/F# Fm Bm7 Bm F#7 Bm7b5 Bm7♭5 Bm7(b5) Amaj7 Gm7 Fmaj13 B7/D# Am(maj7) Em6 Am6 Gmaj7 Gm G/F# F#m E7b9 E7(b9) E4 Ddim7 Csus4 Csus2 Caug Am9 F#m7 Fm6 Fdim F6 Esus4 Emaj7 Em9 Dsus4 Dsus2 Dmaj7 Dm6 Db7 Db D7sus2 D6 C#dim C6 Bbmaj7 Bb Asus4 Asus2 Am/F E7sus4".split(
        " ",
      );

    const chordOf = (name: string) => {
      const { chord } = parseCell(name);
      assert.ok(chord, name);
      return chord;
    };

    /** Checks that a fingering sounds only the chord's tones, with the bass lowest. */
    function sounds(chord: Chord, voicing: Voicing, name: string) {
      const tones = QUALITIES[chord.quality].tones.map((t) => (t + chord.root) % 12);
      if (chord.bass !== undefined) tones.push(chord.bass);
      const notes = pitches(voicing);
      assert.ok(notes.length >= 3, `${name}: ${voicing.frets}`);
      for (const note of notes) assert.ok(tones.includes(note % 12), `${name}: ${voicing.frets}`);
      if (chord.bass !== undefined) assert.equal(notes[0] % 12, chord.bass, `${name}: ${voicing.frets}`);
    }

    test("reads every chord name used in the notes", () => {
      for (const name of NAMES) chordOf(name);
    });

    test("reads the parts of a chord name", () => {
      assert.deepEqual(parseCell("Bm7♭5").chord, { root: 11, quality: "m7b5" });
      assert.deepEqual(parseCell("Bm7(b5)").chord, { root: 11, quality: "m7b5" });
      assert.deepEqual(parseCell("E4").chord, { root: 4, quality: "sus4" });
      assert.deepEqual(parseCell("Emaj7sus").chord, { root: 4, quality: "maj7sus4" });
      assert.deepEqual(parseCell("Am(maj7)").chord, { root: 9, quality: "mmaj7" });
      assert.deepEqual(parseCell("E7(b9)").chord, { root: 4, quality: "7b9" });
      assert.deepEqual(parseCell("Db").chord, { root: 1, quality: "major" });
      assert.deepEqual(parseCell("B7/D#").chord, { root: 11, quality: "7", bass: 3 });
      assert.deepEqual(parseCell("C+").chord, { root: 0, quality: "aug" });
      assert.deepEqual(parseCell("C6/9").chord, { root: 0, quality: "69" });
      assert.deepEqual(parseCell("C/C").chord, { root: 0, quality: "major" });
    });

    test("keeps the root of a name it cannot read, so it can still sound", () => {
      assert.deepEqual(parseCell("Cblues"), { text: "Cblues", root: 0 });
      assert.deepEqual(parseCell("N.C."), { text: "N.C." });
    });

    test("reads a sheet with headers, sections, splits, unknowns and notes", () => {
      const sheet = parseSheet(
        'tempo: 96\nbeats: 2\nVerse:\nAm E4 - Fmaj7 C\nE7 Am Dm7+Em E "slide up"\n\nChorus: Am7 D9 G ?\n"a note before any chord" C+',
      );
      assert.equal(sheet.tempo, 96);
      assert.equal(sheet.beats, 2);
      assert.deepEqual(
        sheet.sections.map((s) => [
          s.label,
          s.rows.map((r) => r.map((slot) => slot.cells.map((c) => c.text).join("+"))),
        ]),
        [
          [
            "Verse",
            [
              ["Am", "E4", "Fmaj7", "C"],
              ["E7", "Am", "Dm7+Em", "E"],
            ],
          ],
          ["Chorus", [["Am7", "D9", "G", "?"], ["C+"]]],
        ],
      );
      const verse = sheet.sections[0].rows[1];
      assert.deepEqual(verse[3].notes, ["slide up"]);
      // A note goes to the chord before it, even on the next line.
      assert.deepEqual(sheet.sections[1].rows[0][3].notes, ["a note before any chord"]);
      assert.deepEqual(sheet.sections[1].rows[0][3].cells, [{ text: "?" }]);
    });

    test("uses the default tempo and beats, and reads rows without a section", () => {
      const sheet = parseSheet("C G\nAm F");
      assert.equal(sheet.tempo, 90);
      assert.equal(sheet.beats, 4);
      assert.equal(sheet.sections.length, 1);
      assert.equal(sheet.sections[0].label, undefined);
      assert.equal(sheet.sections[0].rows.length, 2);
    });

    test("a split slot shares its beats", () => {
      const times = timeline(parseSheet("tempo: 60\nC Dm7+Em"));
      assert.deepEqual(
        times.map((t) => [t.slot, t.cell, t.start, t.duration]),
        [
          [0, 0, 0, 4],
          [1, 0, 4, 2],
          [1, 1, 6, 2],
        ],
      );
    });

    test("every chord name has a fingering that sounds it", () => {
      for (const name of NAMES) {
        const chord = chordOf(name);
        const all = voicings(database, chord);
        assert.ok(all.length >= 1, name);
        sounds(chord, all[0], name);
      }
    });

    test("open chords come first", () => {
      const first = (name: string) => voicings(database, chordOf(name))[0].frets.join(" ");
      assert.equal(first("C"), "-1 3 2 0 1 0");
      assert.equal(first("Am"), "-1 0 2 2 1 0");
      assert.equal(first("E"), "0 2 2 1 0 0");
      assert.equal(first("D/F#"), "2 0 0 2 3 2");
    });

    test("turns the database's relative frets into frets from the nut", () => {
      const [, second] = voicings(database, chordOf("F"));
      assert.deepEqual(second, { frets: [-1, 3, 3, 5, 6, 5], fingers: [0, 1, 1, 2, 4, 3], barres: [3] });
    });

    test("works out chords the database lacks", () => {
      for (const name of ["Emaj7sus", "D7sus2", "B7/D#"]) {
        const chord = chordOf(name);
        const all = search(chord);
        assert.ok(all.length >= 2, name);
        for (const v of all) {
          sounds(chord, v, name);
          const fretted = v.frets.filter((f) => f > 0);
          assert.ok(Math.max(...fretted) - Math.min(...fretted) <= 3, `${name}: ${v.frets}`);
          const fingers = (v.fingers ?? []).filter((f) => f > 0);
          assert.ok(Math.max(...fingers) <= 4, `${name}: ${v.fingers}`);
        }
      }
      assert.deepEqual(search(chordOf("E"))[0].frets, [0, 2, 2, 1, 0, 0]);
      assert.deepEqual(search(chordOf("F"))[0], {
        frets: [1, 3, 3, 2, 1, 1],
        fingers: [1, 3, 4, 2, 1, 1],
        barres: [1],
      });
    });

    test("draws a diagram with mutes, open strings, a barre and the first fret's number", () => {
      const open = diagram({ frets: [-1, 0, 2, 2, 1, 0], fingers: [0, 0, 2, 3, 1, 0], barres: [] });
      assert.equal((open.match(/class="mark"/g) ?? []).length, 3);
      assert.equal((open.match(/class="dot"/g) ?? []).length, 3);
      assert.match(open, /class="nut"/);
      const barre = diagram({ frets: [-1, 3, 3, 5, 6, 5], fingers: [0, 1, 1, 2, 4, 3], barres: [3] });
      assert.match(barre, /<text class="base"[^>]*>3<\/text>/);
      assert.match(barre, /<rect class="dot"/);
      assert.doesNotMatch(barre, /class="nut"/);
    });

    test("a plucked string rings at its pitch and fades", () => {
      const rate = 44100;
      const noisy = pluck(196, rate, 2);
      const at = (from: number) => {
        // The period is where the signal best matches itself shifted.
        let best = 0;
        let lag = 0;
        for (let l = 150; l < 300; l++) {
          let sum = 0;
          for (let i = from; i < from + 4000; i++) sum += noisy[i] * noisy[i + l];
          if (sum > best) [best, lag] = [sum, l];
        }
        return lag;
      };
      assert.ok(Math.abs(rate / at(4000) - 196) < 2);
      const energy = (from: number) => noisy.slice(from, from + 4000).reduce((s, x) => s + x * x, 0);
      assert.ok(energy(60000) < energy(2000) / 2);
      assert.ok(noisy.every(Number.isFinite));
    });

    test("keeps only the saved shapes that can pick a fingering", () => {
      assert.deepEqual(readShapes({ shapes: { "0:major:": 2, "2:minor:": 0 } }), {
        "0:major:": 2,
        "2:minor:": 0,
      });
      assert.deepEqual(readShapes({ shapes: { a: "1", b: -1, c: 1.5, d: null, e: 3 } }), { e: 3 });
      for (const data of [null, undefined, {}, { shapes: null }, { shapes: 4 }, "shapes"])
        assert.deepEqual(readShapes(data), {});
    });
  });
});
