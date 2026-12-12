// The Search screen's matching. Everything is already loaded, so searching
// happens here instead of in the database.

import { normalizeName, similarity } from '#lib/entry/similar.ts';

/** What's typed, as separate words: " Test  Char" → ["test", "char"]. */
export function searchWords(query: string): string[] {
	return normalizeName(query).split(' ').filter(Boolean);
}

/** True when every word typed appears somewhere in the text, in any order. */
export function matches(words: string[], text: string): boolean {
	const normalized = normalizeName(text);
	return words.every((word) => normalized.includes(word));
}

/** Names close to what's typed, closest first: for misspellings. */
export function closeNames<T extends { name: string }>(query: string, items: T[]): T[] {
	return items
		.map((item) => ({ item, score: similarity(query, item.name) }))
		.filter((m) => m.score >= 0.3)
		.sort((a, b) => b.score - a.score)
		.map((m) => m.item);
}

/** Splits a text into pieces, marking the ones that match, for highlighting. */
export function highlight(text: string, words: string[]): { text: string; hit: boolean }[] {
	if (!words.length) return [{ text, hit: false }];
	// Longest first, so "character" wins over "char". The replace() keeps
	// characters like "[" and "?" from being read as search patterns.
	const pattern = [...words]
		.sort((a, b) => b.length - a.length)
		.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
		.join('|');
	// Splitting on a pattern in ( ) keeps the matches, as every second piece.
	return text
		.split(new RegExp(`(${pattern})`, 'gi'))
		.map((piece, i) => ({ text: piece, hit: i % 2 === 1 }))
		.filter((piece) => piece.text !== '');
}
