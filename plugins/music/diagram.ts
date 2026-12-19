import type { Voicing } from "./voicing";

const STRING = 10;
const FRET = 12;
const LEFT = 12;
const TOP = 12;

/** Draws a chord box: low E on the left, the nut or the first fret's number at the top. */
export function diagram(voicing: Voicing): string {
  const fretted = voicing.frets.filter((f) => f > 0);
  const highest = Math.max(0, ...fretted);
  const base = highest <= 4 ? 1 : Math.min(...fretted);
  const rows = Math.max(4, highest - base + 1);
  const width = LEFT + STRING * 5 + 6;
  const height = TOP + FRET * rows + 4;
  const x = (string: number) => LEFT + string * STRING;
  const y = (fret: number) => TOP + (fret - base + 0.5) * FRET;
  const parts: string[] = [];

  // One path draws the frets and one the strings, which keeps a page full of diagrams light.
  const frets = Array.from({ length: rows + 1 }, (_, row) => `M${x(0)} ${TOP + row * FRET}H${x(5)}`);
  const strings = Array.from({ length: 6 }, (_, string) => `M${x(string)} ${TOP}V${TOP + rows * FRET}`);
  if (base === 1) parts.push(`<path class="nut" d="${frets.shift()}" stroke-width="3"/>`);
  parts.push(`<path class="fret" d="${frets.join("")}"/>`, `<path class="string" d="${strings.join("")}"/>`);
  if (base > 1)
    parts.push(`<text class="base" x="${LEFT - 4}" y="${y(base) + 3.5}" text-anchor="end">${base}</text>`);

  const covered = new Set<number>();
  for (const barre of voicing.barres) {
    const from = voicing.frets.indexOf(barre);
    const to = voicing.frets.lastIndexOf(barre);
    if (from < 0 || to <= from) continue;
    for (let s = from; s <= to; s++) if (voicing.frets[s] === barre) covered.add(s);
    parts.push(
      `<rect class="dot" x="${x(from) - 4}" y="${y(barre) - 4}" width="${x(to) - x(from) + 8}" height="8" rx="4"/>`,
    );
  }
  voicing.frets.forEach((fret, string) => {
    const cx = x(string);
    if (fret < 0) {
      const d = 2.6;
      const cy = TOP - 6;
      parts.push(
        `<path class="mark" d="M${cx - d} ${cy - d}L${cx + d} ${cy + d}M${cx + d} ${cy - d}L${cx - d} ${cy + d}"/>`,
      );
    } else if (fret === 0) parts.push(`<circle class="mark" cx="${cx}" cy="${TOP - 6}" r="2.8"/>`);
    else {
      if (!covered.has(string)) parts.push(`<circle class="dot" cx="${cx}" cy="${y(fret)}" r="4"/>`);
      const finger = voicing.fingers?.[string];
      const first = voicing.frets.indexOf(fret) === string;
      if (finger && (!covered.has(string) || first))
        parts.push(
          `<text class="finger" x="${cx}" y="${y(fret) + 2.4}" text-anchor="middle">${finger}</text>`,
        );
    }
  });

  return `<svg class="botre-chord-diagram" viewBox="0 0 ${width} ${height}" width="${width * 1.25}" height="${height * 1.25}" aria-hidden="true">${parts.join("")}</svg>`;
}
