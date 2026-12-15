export interface Mic {
  /** Hands over what is left, then closes the microphone. */
  stop(): Promise<void>;
}

// Sends 80 ms at a time. An empty message asks for the rest, and an empty answer ends it.
const WORKLET = `
registerProcessor("botre-mic", class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunk = new Int16Array(1280);
    this.size = 0;
    this.port.onmessage = () => {
      this.port.postMessage(this.chunk.slice(0, this.size));
      this.port.postMessage(null);
      this.done = true;
    };
  }
  process([[samples]]) {
    if (this.done) return false;
    for (const sample of samples ?? []) {
      this.chunk[this.size++] = Math.max(-1, Math.min(1, sample)) * 32767;
      if (this.size === this.chunk.length) {
        this.port.postMessage(this.chunk.slice());
        this.size = 0;
      }
    }
    return true;
  }
});
`;

/** Opens the default microphone as 16 kHz mono. */
export async function openMic(onSamples: (samples: Int16Array) => void): Promise<Mic> {
  const context = new AudioContext({ sampleRate: 16000 });
  // Both take a moment, and talking starts right away.
  const opening = navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
  const close = async () => {
    const stream = await opening.catch(() => null);
    for (const track of stream?.getTracks() ?? []) track.stop();
    await context.close();
  };
  try {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
    const loading = context.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    const [stream] = await Promise.all([opening, loading]);
    const node = new AudioWorkletNode(context, "botre-mic", {
      numberOfOutputs: 0,
      channelCount: 1,
      channelCountMode: "explicit",
    });
    const finished = new Promise<void>((resolve) => {
      node.port.onmessage = ({ data }) => (data ? onSamples(data) : resolve());
    });
    context.createMediaStreamSource(stream).connect(node);
    await context.resume();
    return {
      async stop() {
        node.port.postMessage(null);
        await Promise.race([finished, new Promise((resolve) => setTimeout(resolve, 500))]);
        await close();
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
