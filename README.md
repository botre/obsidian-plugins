# Obsidian plugins

Personal Obsidian plugins and theme. Heavy libraries load only when a note needs them.

| Plugin                                    | What it does                                |
| ----------------------------------------- | ------------------------------------------- |
| [Plotly](#plotly)                         | Draws charts                                |
| [Music](#music)                           | Draws scores and plays them                 |
| [Chessboard](#chessboard)                 | Shows positions and steps through moves     |
| [TikZ](#tikz)                             | Draws TeX diagrams                          |
| [Formatter](#formatter)                   | Formats a note on save                      |
| [Code fence](#code-fence)                 | Labels code blocks                          |
| [Emoji](#emoji)                           | Finds and inserts emoji                     |
| [Reveal active file](#reveal-active-file) | Jumps to the open note in the file explorer |

## Plotly

Write a chart as YAML or JSON. Only `data` is required:

````markdown
```plotly
data:
  - x: [1, 2, 3, 4]
    y: [1, 0.5, 0.33, 0.25]
    type: bar
layout:
  title: Harmonics
  xaxis: { title: Harmonic }
  yaxis: { title: Amplitude }
```
````

- Hover to read values, drag to zoom, and double-click to reset.
- Types: `scatter`, `bar`, `box`, `histogram`, `heatmap`, `contour`, `violin`, `pie`, `scatterpolar` and `barpolar`.
- Colors and fonts come from the theme unless the block sets its own.
- See the [Plotly reference](https://plotly.com/javascript/reference/) for every option.

## Music

Write a score in ABC notation, in a `music-abc` or `abc` block:

````markdown
```music-abc
X:1
T:
M:4/4
L:1/4
K:C
G2 E2 | D2 C2 |]
```
````

- Press play to hear it. The notes light up as they sound.
- Click a note to hear it alone.
- Playback works offline.
- See the [ABC standard](https://abcnotation.com/wiki/abc:standard:v2.1) for the notation.

## Chessboard

A FEN position on its own is enough. Every setting is optional:

````markdown
```chessboard
fen: rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1
orientation: black
moves: 1. e4 c5 2. Nf3 d6
arrows: e2e4 g1f3
highlights: d4 d5
```
````

- The board opens on the last move. Step through with the buttons, or click the board and use the arrow keys.
- Hover to flip the board or copy its FEN.

## TikZ

Write a full TeX document body:

````markdown
```tikz
\begin{document}
\begin{tikzpicture}[scale=1.5]
  \draw[->] (0,0) -- (3,0) node[right] {$x$};
  \draw[->] (0,0) -- (0,2) node[above] {$y$};
  \draw[thick, blue] (0,0) -- (2,1.5);
\end{tikzpicture}
\end{document}
```
````

- Load packages with `\usepackage` above `\begin{document}`. Only the bundled ones work, such as `amsmath`,
  `pgfplots` and `tikz-3dplot`.
- A diagram compiles once, in the background. After that it loads from the plugin's `cache` folder, which is
  safe to delete.
- Black lines and labels take the theme's text color.

## Formatter

Save with `Ctrl+S`, or `:w` in Vim mode, to format the note with Prettier. It tidies Markdown, tables,
frontmatter, and JS, TS, JSON, YAML, HTML and CSS code blocks. A note that cannot be parsed is left as it was.

## Code fence

Leave a code block that has no language, and the plugin adds one. It leaves the block alone when unsure.

It recognizes Bash, C, C++, CSS, Diff, Dockerfile, Go, HTML, INI, JavaScript, JSON, JSX, Mermaid, Python, Rust,
SQL, TOML, TSX, TypeScript, XML and YAML, plus `music-abc` and `tikz` blocks.

## Emoji

- Type `:` and two letters, such as `:go`, to search. Press `Enter` to insert.
- Type a complete shortcode, such as `:fire:`, to replace it at once.
- Emoji you used recently come first.
- It stays out of the way inside code.

## Reveal active file

Press the crosshair above the file explorer to jump to the open note.

## Development

```sh
pnpm install
pnpm check
pnpm build ~/path/to/vault
```

The last command builds everything and copies it into the vault. Without a path it only builds.

## Theme

Latte Ink is a quiet, light-only theme. Its stylesheet has four layers:

1. The palette holds every color value.
2. The scale holds every spacing step. One step is a quarter of the text size.
3. The roles say what each color and gap is for, such as headings or links.
4. The rest maps roles to Obsidian's own variables.

To restyle, edit the roles. `pnpm check` fails on a color outside the palette or a fixed margin, padding or
gap. The plugins take their colors from Obsidian's variables, so they follow the theme.
