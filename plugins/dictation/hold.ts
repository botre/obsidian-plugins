/** Tells a held key from a tapped one. */
export class Hold {
  private state: "idle" | "waiting" | "held" = "idle";
  private timer: ReturnType<typeof setTimeout> | undefined;

  private delay: number;
  private begin: () => void;
  private end: () => void;

  constructor(delay: number, begin: () => void, end: () => void) {
    this.delay = delay;
    this.begin = begin;
    this.end = end;
  }

  get isHeld() {
    return this.state === "held";
  }

  /** Returns true when the key should not type anything. */
  press(repeat: boolean): boolean {
    if (this.state !== "idle") return true;
    // A repeat without a first press belongs to a hold that was interrupted.
    if (repeat) return false;
    this.state = "waiting";
    this.timer = setTimeout(() => {
      this.state = "held";
      this.begin();
    }, this.delay);
    return false;
  }

  release() {
    const { isHeld } = this;
    this.reset();
    if (isHeld) this.end();
  }

  /** Another key came in before the delay was over, so this is typing. */
  interrupt() {
    if (this.state === "waiting") this.reset();
  }

  reset() {
    clearTimeout(this.timer);
    this.state = "idle";
  }
}
