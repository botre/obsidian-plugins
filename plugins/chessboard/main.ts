import { Plugin } from "obsidian";
import { registerBlock } from "../../shared/block";
import { lazyEngine } from "../../shared/engine";
import type * as Engine from "./engine";

export default class ChessboardPlugin extends Plugin {
  onload() {
    const engine = lazyEngine<typeof Engine>(this);
    registerBlock(this, "chessboard", async (source, el) => (await engine()).mountBoard(el, source));
  }
}
