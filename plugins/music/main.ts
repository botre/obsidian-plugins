import { Plugin } from "obsidian";
import type abcjs from "abcjs";
import { registerBlock } from "../../shared/block";
import { lazyEngine, hasMethods } from "../../shared/engine";
import type * as Chords from "./engine.chords";
import { mountControls, silence } from "./player";
import { mountScore } from "./score";
import { close, strum } from "./synth";

export default class MusicPlugin extends Plugin {
  private shapes: Promise<Record<string, number>> | undefined;

  onload() {
    const engine = lazyEngine(
      this,
      (value): value is { default: typeof abcjs } =>
        typeof value === "object" &&
        value !== null &&
        "default" in value &&
        hasMethods(value.default, "renderAbc"),
    );
    const render = async (source: string, el: HTMLElement) =>
      mountScore((await engine()).default, el, source);
    registerBlock(this, "music-abc", render);
    registerBlock(this, "abc", render);

    const chords = lazyEngine(
      this,
      (value): value is typeof Chords => hasMethods(value, "mountChords"),
      "engine.chords.js",
    );
    registerBlock(this, "chords", async (source, el) => {
      const [{ mountChords }, shapes] = await Promise.all([chords(), this.loadShapes()]);
      const save = () => void this.saveData({ shapes });
      return mountChords({ mountControls, silence, strum, shapes, save }, el, source);
    });
    this.register(() => {
      silence();
      close();
    });
  }

  private loadShapes = () =>
    (this.shapes ??= this.loadData().then((data) => {
      const shapes: unknown = data?.shapes;
      return typeof shapes === "object" && shapes !== null ? (shapes as Record<string, number>) : {};
    }));
}
