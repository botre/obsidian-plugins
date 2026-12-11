import { formatWithCursor } from "prettier/standalone";
import * as babel from "prettier/plugins/babel";
import * as estree from "prettier/plugins/estree";
import * as html from "prettier/plugins/html";
import * as markdown from "prettier/plugins/markdown";
import * as postcss from "prettier/plugins/postcss";
import * as typescript from "prettier/plugins/typescript";
import * as yaml from "prettier/plugins/yaml";

const plugins = [markdown, yaml, babel, estree as any, html, postcss, typescript];

export const format = (text: string, cursorOffset: number) =>
  formatWithCursor(text, { parser: "markdown", plugins, cursorOffset });
