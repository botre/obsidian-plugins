export type Entry = [emoji: string, names: string, keywords: string];

/** Best matches first: recent, then exact name, name prefix, word start, anywhere, keyword. */
export function search(entries: Entry[], query: string, recent: string[], limit = 12): Entry[] {
  const q = query.toLowerCase();
  const scored: [number, number, Entry][] = [];
  entries.forEach((entry, index) => {
    const score = rank(entry, q);
    if (score === null) return;
    const used = recent.indexOf(entry[0]);
    scored.push([used === -1 ? score : score - 1.5 - (recent.length - used) / 1000, index, entry]);
  });
  return scored
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .slice(0, limit)
    .map(([, , entry]) => entry);
}

function rank([, names, keywords]: Entry, q: string): number | null {
  let best: number | null = null;
  for (const name of names.split(" ")) {
    const score =
      name === q ? 0 : name.startsWith(q) ? 1 : name.includes("_" + q) ? 2 : name.includes(q) ? 4 : null;
    if (score !== null && (best === null || score < best)) best = score;
  }
  if (best !== null) return best;
  return keywords.split(" ").some((word) => word.startsWith(q)) ? 3 : null;
}

export const byName = (entries: Entry[], name: string) =>
  entries.find(([, names]) => names.split(" ").includes(name.toLowerCase()));
