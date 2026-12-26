import { create } from 'zustand';

import { readJson, writeJson } from './storage';

const SAVED = 'search.recent';
const LIMIT = 12;

export const useRecentSearches = create<{ queries: string[] }>()(() => ({
  queries: readJson<string[]>(SAVED) ?? [],
}));

function save(queries: string[]): void {
  useRecentSearches.setState({ queries });
  writeJson(SAVED, queries);
}

export function rememberSearch(query: string): void {
  const text = query.trim();
  if (text.length < 2) return;
  const others = useRecentSearches
    .getState()
    .queries.filter((item) => item.toLowerCase() !== text.toLowerCase());
  save([text, ...others].slice(0, LIMIT));
}

export function forgetSearch(query: string): void {
  save(useRecentSearches.getState().queries.filter((item) => item !== query));
}

export function forgetSearches(): void {
  save([]);
}
