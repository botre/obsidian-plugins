# Obsidian plugins

Personal Obsidian plugins and theme. Heavy libraries load only when a note needs them.

| Plugin             | What it does                                                       |
| ------------------ | ------------------------------------------------------------------ |
| Plotly             | Charts from `plotly` blocks                                        |
| Music              | Playable scores from `music-abc` and `abc` blocks                  |
| Chessboard         | Boards from `chessboard` blocks                                    |
| TikZ               | Diagrams from `tikz` blocks, compiled in the background and cached |
| Formatter          | Formats a note with Prettier on save, including Vim's `:w`         |
| Code fence         | Labels a code block when the cursor leaves it                      |
| Emoji              | Emoji picker on `:`, and replacement of complete shortcodes        |
| Reveal active file | Adds a button to the file explorer that jumps to the open note     |

## Chessboard blocks

A FEN position on its own is enough. Every setting is optional:

```text
fen: rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1
orientation: black
moves: 1. e4 c5 2. Nf3 d6
arrows: e2e4 g1f3
highlights: d4 d5
```

## Development

```sh
pnpm install
pnpm check
pnpm build ~/path/to/vault
```

The last command builds everything and copies it into the vault. Without a path it only builds.

## Theme

Latte Ink is a quiet, light-only theme. Its stylesheet has three layers:

1. The palette holds every color value.
2. The roles say what each color is for, such as headings or links.
3. The rest maps roles and palette colors to Obsidian's own variables.

To restyle, edit the roles. `pnpm check` fails on a color value outside the palette. The plugins take their
colors from Obsidian's variables, so they follow the theme.
