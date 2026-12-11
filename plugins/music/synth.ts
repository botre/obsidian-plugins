export interface Note {
  pitch: number;
  start: number;
  duration: number;
}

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
  void context.resume();
  return context;
}

/** The time on the audio clock, in seconds. */
export const now = () => audio().currentTime;

/**
 * Plays notes timed in seconds and returns when they start on the audio clock.
 * It replaces whatever is playing, unless `at` queues the notes to follow on.
 */
export function play(notes: Note[], at?: number) {
  const ctx = audio();
  if (at === undefined || !output) {
    stop();
    output = ctx.createGain();
    output.gain.value = 0.26;
    output.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
  }
  const master = output;
  const begin = at ?? ctx.currentTime + 0.06;
  for (const note of notes) {
    const at = begin + note.start;
    const end = at + Math.max(note.duration, 0.12);
    const tone = ctx.createOscillator();
    tone.setPeriodicWave(wave);
    tone.frequency.value = 440 * 2 ** ((note.pitch - 69) / 12);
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

export function stop() {
  if (!output || !context) return;
  const old = output;
  old.gain.setTargetAtTime(0, context.currentTime, 0.015);
  setTimeout(() => old.disconnect(), 150);
  output = undefined;
}
