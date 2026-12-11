export type Entry = [emoji: string, names: string, keywords: string];

/** Best matches first: recent, then exact name, name prefix, word start, exact keyword, keyword, anywhere. */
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
  const words = keywords.split(" ");
  if (words.includes(q)) return 2.5;
  return words.some((word) => word.startsWith(q)) ? 3 : null;
}

/** Emoji with symbols mixed in: a symbol's full name leads, and other symbols follow the emoji. */
export function searchAll(emoji: Entry[], symbols: Entry[], query: string, recent: string[], limit = 12) {
  const q = query.toLowerCase();
  const found = search(symbols, q, recent, 4);
  const exact = found.filter(([, names]) => names.split(" ").includes(q));
  const rest = found.filter((entry) => !exact.includes(entry));
  return [...exact, ...search(emoji, q, recent, limit - found.length), ...rest];
}

export function withSynonyms(entries: Entry[], synonyms: Record<string, string>): Entry[] {
  const plain = (text: string) => text.replaceAll("\uFE0F", "");
  const words = new Map<string, string[]>();
  for (const [word, emoji] of Object.entries(synonyms))
    for (const one of emoji.split(" ")) words.set(plain(one), [...(words.get(plain(one)) ?? []), word]);
  return entries.map(([emoji, names, keywords]) => [
    emoji,
    names,
    [keywords, ...(words.get(plain(emoji)) ?? [])].join(" "),
  ]);
}

export const byName = (entries: Entry[], name: string) =>
  entries.find(([, names]) => names.split(" ").includes(name.toLowerCase()));
