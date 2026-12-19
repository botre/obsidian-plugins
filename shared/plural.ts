/** Counts things in words, such as `1 note` or `3 notes`. */
export const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;
