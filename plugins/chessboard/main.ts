import { Plugin } from "obsidian";
import { registerBlock } from "../../shared/block";
import { lazyEngine, hasMethods } from "../../shared/engine";
import type * as Engine from "./engine";

export default class ChessboardPlugin extends Plugin {
  onload() {
    const engine = lazyEngine(this, (value): value is typeof Engine => hasMethods(value, "mountBoard"));
    registerBlock(this, "chessboard", async (source, el) => (await engine()).mountBoard(el, source));
  }
}
