import entries from "virtual:emoji";
import { byName as find, search as rank } from "./search";

export const byName = (name: string) => find(entries, name);
export const search = (query: string, recent: string[]) => rank(entries, query, recent);
