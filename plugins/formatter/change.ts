/**
 * The smallest edit that turns `before` into `after`: what lies between the parts that are the same at both
 * ends. Replacing only that leaves the rest of the note as the editor had it.
 */
export function changedRange(before: string, after: string) {
  let start = 0;
  while (start < before.length && before[start] === after[start]) start++;
  let end = 0;
  const room = Math.min(before.length, after.length) - start;
  while (end < room && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return { from: start, to: before.length - end, text: after.slice(start, after.length - end) };
}
