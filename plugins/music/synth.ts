import { pluck } from "./pluck";

export interface Note {
  pitch: number;
  start: number;
  duration: number;
}

/** The frequency of a MIDI pitch, where 69 is A at 440 Hz. */
const frequency = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);

let context: AudioContext | undefined;
let wave: PeriodicWave;
let output: GainNode | undefined;

function audio() {
  if (!context) {
    context = new AudioContext();
    wave = context.createPeriodicWave(
      new Float32Array(8),
      new Float32Array([0, 1, 0.42, 0.2, 0.1, 0.06, 0.03, 0.02]),
    );
  }
  if (context.state === "suspended") void context.resume();
  return context;
}

/** The time on the audio clock, in seconds. */
export const now = () => audio().currentTime;

/**
 * Plays notes timed in seconds and returns when they start on the audio clock.
 * It replaces whatever is playing, unless `at` queues the notes to follow on.
 */
export function play(notes: Note[], at?: number) {
  const { ctx, master, begin } = open(at);
  for (const note of notes) {
    const at = begin + note.start;
    const end = at + Math.max(note.duration, 0.12);
    const tone = ctx.createOscillator();
    tone.setPeriodicWave(wave);
    tone.frequency.value = frequency(note.pitch);
    const filter = ctx.createBiquadFilter();
    filter.frequency.setValueAtTime(5200, at);
    filter.frequency.exponentialRampToValueAtTime(1100, at + 0.6);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(1, at + 0.006);
    gain.gain.setTargetAtTime(0.3, at + 0.006, 0.35);
    gain.gain.setTargetAtTime(0, end, 0.07);
    tone.connect(filter).connect(gain).connect(master);
    tone.start(at);
    tone.stop(end + 0.5);
  }
  return begin;
}

/** A chord strummed down from its lowest string and held for its duration. */
export interface Strum {
  pitches: number[];
  start: number;
  duration: number;
}

const strings = new Map<number, AudioBuffer>();

function string(ctx: AudioContext, pitch: number) {
  let buffer = strings.get(pitch);
  if (!buffer) {
    const samples = pluck(frequency(pitch), ctx.sampleRate, 6);
    buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
    buffer.copyToChannel(samples, 0);
    strings.set(pitch, buffer);
  }
  return buffer;
}

/** Plays strummed chords timed in seconds, and returns when they start, as `play` does. */
export function strum(chords: Strum[], at?: number) {
  const { ctx, master, begin } = open(at);
  // A guitar body: a little warmth low down, and no fizz on top.
  const body = ctx.createBiquadFilter();
  body.type = "peaking";
  body.frequency.value = 180;
  body.gain.value = 4;
  const top = ctx.createBiquadFilter();
  top.frequency.value = 4200;
  body.connect(top).connect(master);
  for (const chord of chords) {
    const at = begin + chord.start;
    const end = at + Math.max(chord.duration, 0.2);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.55, at);
    // The hand mutes the strings just before the next chord.
    gain.gain.setTargetAtTime(0, end - 0.03, 0.03);
    gain.connect(body);
    chord.pitches.forEach((pitch, i) => {
      const source = ctx.createBufferSource();
      source.buffer = string(ctx, pitch);
      source.connect(gain);
      source.start(at + i * 0.02);
      source.stop(end + 0.3);
    });
  }
  return begin;
}

/** Starts a new output, unless `at` queues onto the current one. */
function open(at?: number) {
  const ctx = audio();
  if (at === undefined || !output) {
    stop();
    output = ctx.createGain();
    output.gain.value = 0.26;
    output.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
  }
  return { ctx, master: output, begin: at ?? ctx.currentTime + 0.06 };
}

/** Lets the audio go, for when the plugin is turned off. */
export function close() {
  void context?.close();
  context = output = undefined;
  strings.clear();
}

export function stop() {
  if (!output || !context) return;
  const old = output;
  old.gain.setTargetAtTime(0, context.currentTime, 0.015);
  setTimeout(() => old.disconnect(), 150);
  output = undefined;
}
