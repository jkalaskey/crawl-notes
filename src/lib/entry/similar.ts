// Duplicate checks for names (entities, Kinds, tags).
//
// normalizeName matches the database's private.normalize_name: two names
// that normalize the same are the same name. similarity is a rough copy of
// Postgres's pg_trgm, which compares names by their three-letter chunks.
// In Phase 3b the database does the near-match search; this stand-in lets
// the prototype show the "Did you mean…?" prompts.

export function normalizeName(name: string): string {
	return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

function trigrams(text: string): Set<string> {
	const set = new Set<string>();
	for (const word of normalizeName(text).split(/[^\p{L}\p{N}]+/u)) {
		if (!word) continue;
		const padded = `  ${word} `;
		for (let i = 0; i < padded.length - 2; i++) set.add(padded.slice(i, i + 3));
	}
	return set;
}

// 0 = nothing in common, 1 = the same.
export function similarity(a: string, b: string): number {
	const ta = trigrams(a);
	const tb = trigrams(b);
	if (ta.size === 0 || tb.size === 0) return 0;
	let shared = 0;
	for (const t of ta) if (tb.has(t)) shared++;
	return shared / (ta.size + tb.size - shared);
}

// Existing items whose names are close to `query` but not an exact match.
export function nearMatches<T extends { name: string }>(
	query: string,
	items: T[],
	threshold = 0.3
): T[] {
	const q = normalizeName(query);
	if (!q) return [];
	return items
		.filter((item) => normalizeName(item.name) !== q)
		.map((item) => ({ item, score: similarity(query, item.name) }))
		.filter((m) => m.score >= threshold)
		.sort((a, b) => b.score - a.score)
		.map((m) => m.item);
}
