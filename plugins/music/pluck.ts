/**
 * A plucked steel string by Karplus-Strong: a burst of noise runs round a delay line one period long, and an
 * averaging filter in the loop takes the highs out a little more on every pass. An all-pass filter adds the
 * fraction of a sample the delay line cannot, so the string stays in tune high up the neck.
 */
export function pluck(frequency: number, sampleRate: number, seconds: number, random = Math.random) {
  const out = new Float32Array(Math.round(sampleRate * seconds));
  const period = sampleRate / frequency;
  // The averaging filter delays half a sample, and the all-pass the rest.
  const delay = Math.floor(period - 0.6);
  const fraction = period - 0.5 - delay;
  const c = (1 - fraction) / (1 + fraction);
  // Low strings ring longer than high ones.
  const loss = 0.9985 - Math.min(frequency, 1200) * 4e-7;

  // Plucking a fifth of the way along removes the harmonics that have a node there.
  const burst = new Float32Array(delay + 1);
  let smooth = 0;
  for (let i = 0; i <= delay; i++) {
    smooth += 0.6 * (random() * 2 - 1 - smooth);
    burst[i] = smooth;
  }
  const pick = Math.max(1, Math.round(delay / 5));
  for (let i = 0; i <= delay; i++) out[i] = 0.8 * (burst[i] - (i >= pick ? burst[i - pick] : 0));

  let input = 0;
  let output = 0;
  for (let n = delay + 1; n < out.length; n++) {
    const x = loss * 0.5 * (out[n - delay] + out[n - delay - 1]);
    output = c * x + input - c * output;
    input = x;
    out[n] = output;
  }
  return out;
}
