import { Plugin } from "obsidian";
import { registerBlock } from "../../shared/block";
import { mountBoard } from "./board";

export default class ChessboardPlugin extends Plugin {
  onload() {
    registerBlock(this, "chessboard", (source, el) => mountBoard(el, source));
  }
}
