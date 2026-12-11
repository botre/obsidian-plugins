import { Plugin } from "obsidian";
import type abcjs from "abcjs";
import { registerBlock } from "../../shared/block";
import { lazyEngine } from "../../shared/engine";
import { mountScore } from "./score";

export default class MusicPlugin extends Plugin {
  onload() {
    const engine = lazyEngine<{ default: typeof abcjs }>(this);
    const render = async (source: string, el: HTMLElement) =>
      mountScore((await engine()).default, el, source);
    registerBlock(this, "music-abc", render);
    registerBlock(this, "abc", render);
  }
}
