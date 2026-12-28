# Obsidian plugins

Personal Obsidian plugins and theme. Heavy libraries load only when a note needs them.

| Plugin                                    | What it does                                |
| ----------------------------------------- | ------------------------------------------- |
| [Plot](#plot)                             | Draws charts and plots formulas             |
| [Music](#music)                           | Draws scores and chord sheets, plays them   |
| [Chessboard](#chessboard)                 | Shows positions, steps through moves, plays |
| [TikZ](#tikz)                             | Draws TeX diagrams                          |
| [Formatter](#formatter)                   | Formats a note on save, or the whole vault  |
| [Code fence](#code-fence)                 | Labels, highlights and pastes code          |
| [Emoji](#emoji)                           | Finds and inserts emoji and symbols         |
| [Reveal active file](#reveal-active-file) | Jumps to the open note in the file explorer |
| [Review](#review)                         | Reviews, stages, commits and pushes changes |
| [Dictation](#dictation)                   | Types what you say while you hold Space     |
| [Tidy](#tidy)                             | Deletes empty notes and folders             |
| [YouTube](#youtube)                       | Plays YouTube links beside the note         |
| [Database](#database)                     | Browses, adds to and logs in SQLite files   |

## Plot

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

### Formulas

A `plot` block draws formulas without any data:

````markdown
```plot
title: Wave
x = -2pi..2pi
y = a*sin(b*x)
y = a*exp(-x^2)
a = 1 [0, 3]
b = 2 [1, 6]
```
````

- Write one formula per line, as `y = …`, `f(x) = …` or on its own. `2x` means `2*x`.
- A value with a range, such as `a = 1 [0, 3]`, becomes a slider. Without one, such as `a = 1`, it stays fixed.
- `x = from..to` sets the width, and `y = from..to` the height. Anything after `#` is a comment.
- Functions: `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `sinh`, `cosh`, `tanh`, `exp`, `ln`, `log` (base 10),
  `log2`, `sqrt`, `abs`, `sign`, `floor`, `ceil`, `round`, `min` and `max`. Constants: `pi` and `e`.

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
- Below play sit a loop button and a speed button, which steps through 1×, 0.75×, 0.5×, 1.25× and 1.5×.
- Click a note to hear it alone.
- Playback works offline.
- See the [ABC standard](https://abcnotation.com/wiki/abc:standard:v2.1) for the notation.

### Chords

A `chords` block shows a guitar diagram for each chord and strums them:

````markdown
```chords
tempo: 90
beats: 4
Verse:
Am E4 Fmaj7 C
E7 Am Dm7+Em E "slide up"
Chorus: Am7 D9 G ?
```
````

- `tempo` and `beats` come first, and both are optional. A chord lasts 4 beats at 90 a minute unless they say
  otherwise.
- A line that ends in `:` starts a section. The label may also share its line with chords.
- Separate chords with spaces. A lone `-` between them is ignored. `Dm7+Em` shares one chord's beats between
  two chords.
- `?` stands for a chord you do not know yet. It stays silent.
- Text in double quotes is a note on the chord before it. It shows under the chord.
- Press play to hear the chords strummed, each held for its beats. The one sounding lights up. The loop button
  repeats the block. The tempo button shows the beats a minute, and steps through 1×, 0.75×, 0.5×, 1.25× and 1.5× of
  the block's tempo.
- Click a chord to hear it alone. Click its diagram for the next shape, or `Shift`-click for the one before. Every
  chord with that name changes, in every note, and the choice is remembered.
- Shapes come from [chords-db](https://github.com/tombatossals/chords-db). For a chord it lacks, such as `D7sus2` or
  `B7/D#`, the plugin works out shapes of its own. A name it cannot read shows without a diagram and plays its root.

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

- The board opens on the last move. Each row holds one move by White and one by Black. Click a move to jump to it, press play to watch the line, or click the board
  and use the arrow keys.
- Drag a piece, or click it and then a square, to try other moves. They are not saved, and the circular arrow
  returns to the note.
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
- When TeX rejects a diagram, a card shows the line and suggests a fix.
- Black lines and labels take the theme's text color.

## Formatter

Save with `Ctrl+S`, or `:w` in Vim mode, to format the note with Prettier. It tidies Markdown, tables,
frontmatter, and JS, TS, JSON, YAML, HTML and CSS code blocks. A note that cannot be parsed is left as it was.

- `Formatter: Format` formats the open note without saving it.
- `Formatter: Format vault` formats every note, after asking. It ends with how many changed, and names any that could
  not be parsed.

## Code fence

Leave a code block that has no language, and the plugin adds one. It leaves the block alone when unsure.

It recognizes Bash, C, C++, CSS, Diff, Dockerfile, Go, HTML, INI, JavaScript, JSON, JSX, Mermaid, Python, Rust,
SQL, TOML, TSX, TypeScript, XML and YAML, plus `music-abc` and `tikz` blocks.

Paste several lines of code on an empty line, and they become a labeled block. Undo once for the plain text, or
paste with `Ctrl+Shift+V` to skip it.

Settings after the language style a block, in the form that Docusaurus and Expressive Code use:

````markdown
```python {2-3} title="attack.py" showLineNumbers
def attack(t, a=0.01):
    if t < a:
        return t / a
    return 1.0
```
````

| Setting              | What it does                                  |
| -------------------- | --------------------------------------------- |
| `{1,3-5}`            | Highlights lines                              |
| `ins={2}` `del={1}`  | Shows lines as added or removed               |
| `"text"` `/pattern/` | Highlights words, or anything a pattern finds |
| `title="file.py"`    | Adds a title                                  |
| `showLineNumbers`    | Numbers the lines                             |
| `showLineNumbers=10` | Starts the numbers at 10                      |

## Emoji

- Type `:` and two letters, such as `:go`, to search. Press `Enter` to insert.
- Type a complete shortcode, such as `:fire:`, to replace it at once.
- Search by meaning too, such as `:celebrate` or `:deadline`.
- Symbols are mixed in: arrows, math, Greek and music, such as `:alpha`, `:approx` or `:flat`.
- Emoji you used recently come first.
- It does nothing inside fenced code blocks or inline code.

## Reveal active file

Press the crosshair above the file explorer to jump to the open note.

## Review

Review shows every changed note on one page, with removed words in red and added words in green. Open it from its tab in
the left sidebar, next to the file explorer, where the changed notes are listed. The count in the status bar and
`Review: Open` open it too. It needs Git, and a vault that is the top folder of a repository.

| Key     | What it does                                               |
| ------- | ---------------------------------------------------------- |
| `j` `k` | Goes to the next or previous note                          |
| `Enter` | Folds or unfolds the note or folder                        |
| `Space` | Stages the note, or unstages it                            |
| `d`     | Discards the changes to the note, and goes to the next one |
| `v`     | Switches between the diff and the rendered note            |
| `e`     | Opens the note in a new tab                                |
| `n`     | Adds a comment to the whole note                           |
| `z`     | Undoes the last step, up to the last commit                |
| `c`     | Commits what is staged                                     |
| `p`     | Pushes                                                     |

- When you close the review or go to another tab, the sidebar goes back to the file explorer.
- Notes are listed under their folders. On a folder, `Space` stages everything in it. `h` and `l` fold and unfold it.
- Staging means you have read it. When a note changes after that, only the new edits come back.
- In a note of more than 100 lines, unchanged parts are hidden, except for three lines around each change. Click
  **Show … unchanged lines** to open one. It stays open until you close Review.
- Click a line to edit it. Press `Enter` to save or `Esc` to cancel.
- Click **Preview** to see the current Markdown note with images, charts, and plots. Click **Diff** to return to the changes.
- Hover a line and press `+` to leave a comment. Drag the `+` up or down to cover more lines. **Copy all** copies each one with its file name and line.
  Review comments disappear when you clear them or close Obsidian.
- A push shows a spinner on its button, and a notice until Git is done.
- Discarding keeps a copy for 30 days, in `.git/botre-review`. Run `Review: Restore a discarded note` to get
  one back.
- Files in `.obsidian` are grouped as one item, which cannot be discarded here. The window layout in
  `workspace.json` is left out, since Obsidian rewrites it whenever a pane moves.
- It does not pull. When the remote has newer commits, pull them with Git first.

## Dictation

Hold `Space` in a note and talk. The cursor turns into a rainbow block while the microphone is on, and the words appear
as you speak. Let go to write them into the note. A tap still types a space.

- Press `Esc` while you hold `Space` to throw the words away.
- Undo once to remove a whole dictation.
- `Dictation: Switch language` goes to the next language. The settings list them, `en` and `fr` by default.
- In Vim mode it works in insert mode only.
- The model loads on first use and is unloaded after ten idle minutes. Audio stays on this computer, unless you set up
  an engine that sends it elsewhere.

### Choosing a model

It needs Node.js and a model. Any streaming model from
[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx/releases/tag/asr-models) works, such as
`sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-160ms-int8`, which knows English and French. Unpack one, and put the path
of its folder in the settings.

The plugin works out the kind of model from its files. For one that needs other options, add a `dictation.json` to its
folder with the fields of sherpa-onnx's `OnlineRecognizerConfig`:

```json
{ "featConfig": { "featureDim": 128 }, "modelConfig": { "numThreads": 4 } }
```

### Using another engine

Set the engine to **Custom command** to run any program instead. It reads one JSON object per line and answers in the
same way. Audio is 16 kHz mono, as base64 of signed 16-bit little-endian samples.

| To the engine                                  | From the engine                                |
| ---------------------------------------------- | ---------------------------------------------- |
| `{"type": "start", "id": 1, "language": "en"}` | `{"type": "partial", "id": 1, "text": "Hel"}`  |
| `{"type": "audio", "id": 1, "data": "…"}`      | `{"type": "final", "id": 1, "text": "Hello."}` |
| `{"type": "stop", "id": 1}`                    | `{"type": "error", "message": "…"}`            |
| `{"type": "cancel", "id": 1}`                  |                                                |

Each `text` is the whole transcript so far. An engine without a live preview sends only `final`.

## Tidy

`Tidy: Delete empty notes and folders` lists every note with nothing but whitespace in it, and every folder with no
file left inside, then moves them to the trash once you agree. A note that is open in a tab stays, such as today's
daily note before you write in it. A note over 4 KB (4096 bytes) is never read, so it stays even if it holds only
whitespace. Links to a deleted note are not checked.

## YouTube

Click a YouTube link in a note, and the video plays in a pane beside it. `Ctrl`-click, or `Cmd`-click on a Mac, to
open it in the browser instead. `YouTube: Open YouTube link under cursor` does the same from the keyboard.

It knows watch, `youtu.be`, Shorts, live, embed and playlist links, and starts at the time in `t=` or `start=`.

**Flip** mirrors the picture, so a technique shown on the other side looks as if you were doing it. The controls and
captions stay readable, and the video stays mirrored in full screen.

| Key     | What it does                                  |
| ------- | --------------------------------------------- |
| `Space` | Plays or pauses                               |
| `←` `→` | Goes back or forward 5 seconds                |
| `<` `>` | Slows down or speeds up, from 0.5× to 2×      |
| `h`     | Flips the picture                             |
| `a` `b` | Sets where the loop starts, and where it ends |
| `x`     | Stops looping                                 |

- The keys work once you click the pane or the video.
- Setting B starts the loop at once. Without an A, it loops from the start.
- The pane keeps one video at a time. It stays flipped for the next one, until you flip it back.
- It is for desktop only. When YouTube will not play a video here, the pane says so and links to the browser.

## Database

Click a `.db` file in the file explorer, or the database button in the ribbon, to browse a SQLite database. Search,
pick a type, and click a heading to sort. A third click goes back to the usual order. **Add** makes a new row, and
warns when it is already there.

Every table and view shows up by itself, and new ones need no setup. Three names mean something:

| Name                | What it does                                                        |
| ------------------- | ------------------------------------------------------------------- |
| a column `type`     | Becomes the buttons above the list                                  |
| a column `date`     | Puts the newest first, by year, unless the table has a log          |
| a column `title`    | Comes first. Without one, `name` does                               |
| a table `media_log` | Logs the rows of `media`, through the columns `media_id` and `date` |

A row with a log has a `+`, which logs it for today. Right-click the row to log it for yesterday. A log entry is a date
or only a year, and rows are grouped by the year of the last one.

- Changing or deleting a row takes SQL, such as with `sqlite3 data.db`. An open tab shows the result at once.
- It is for desktop only.

### Git

Git cannot compare a binary file, so ignore the database and commit a text copy. Start one beside it:

```sh
printf '%s\n' '*.db' '*.db-*' >> .gitignore
sqlite3 data.db .dump > data.sql
```

The plugin then refreshes the copy after every change, which needs `sqlite3`. It leaves a database without a copy alone.
To catch changes made while Obsidian is closed, save this as `.git/hooks/pre-commit` and run `chmod +x` on it:

```sh
#!/bin/sh
# Refreshes the text copy of the database, so that every commit holds its latest state.
# The Database plugin does the same after each change. This also catches changes made elsewhere.
set -e
[ -s data.db ] || exit 0
# A dump of a damaged database can look complete, so check it first.
if [ "$(sqlite3 -readonly data.db 'PRAGMA integrity_check' 2>&1)" != ok ]; then
  echo "data.db is damaged. Restore it from data.sql, or commit with --no-verify" >&2
  exit 1
fi
new=$(mktemp)
trap 'rm -f "$new"' EXIT
# To a temporary file first, so that a failure cannot leave half a copy.
sqlite3 -readonly data.db .dump > "$new"
cmp -s "$new" data.sql || cat "$new" > data.sql
git add data.sql
```

After a clone, run `Database: Rebuild from the text copy`.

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
