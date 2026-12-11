import entries from "virtual:emoji";
import { byName as find, searchAll, withSynonyms } from "./search";
import { SYMBOLS, SYNONYMS } from "./words";

const emoji = withSynonyms(entries, SYNONYMS);

export const byName = (name: string) => find(emoji, name) ?? find(SYMBOLS, name);
export const search = (query: string, recent: string[]) => searchAll(emoji, SYMBOLS, query, recent);
