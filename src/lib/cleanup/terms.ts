// The vocabulary facts are filed with, as the Terms screen shows it: six
// lists, what uses each term, and what merging two of them would do. The
// changes themselves are renameTerm(), mergeTerm(), and deleteTerm() in
// store.svelte.ts.
//
// The lists here are the database's tables. The terms in them always come
// from the database.

import { normalizeName } from '#lib/entry/similar.ts';
import type { Fact, Kind } from '#lib/entry/types.ts';
import type { CleanupStore } from './store.svelte';

export const TERM_LISTS = [
	{ id: 'types', label: 'Types', one: 'type' },
	{ id: 'subtypes', label: 'Sub-types', one: 'sub-type' },
	{ id: 'kinds', label: 'Kinds', one: 'Kind' },
	{ id: 'nameTypes', label: 'Name types', one: 'name type' },
	{ id: 'relationships', label: 'Relationships', one: 'relationship' },
	{ id: 'tags', label: 'Tags', one: 'tag' }
] as const;

export type TermList = (typeof TERM_LISTS)[number]['id'];

export type Term = {
	id: string;
	name: string;
	typeId?: string; // sub-types only: the type it belongs to
	inverseName?: string | null; // relationships only; null when it reads the same both ways
};

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A list's terms in alphabetical order. Sub-types are sorted by their type first. */
export function termsOf(store: CleanupStore, list: TermList): Term[] {
	const terms: Term[] = {
		types: store.entityTypes,
		subtypes: store.entitySubtypes,
		kinds: store.kinds,
		nameTypes: store.nameTypes,
		relationships: store.relationshipTypes,
		tags: store.tags
	}[list].map((t) => ({
		id: t.id,
		name: t.name,
		...('typeId' in t && { typeId: t.typeId }),
		...('inverseName' in t && { inverseName: t.inverseName })
	}));
	const group = (t: Term) => (t.typeId ? store.typeName(t.typeId) : '');
	return terms.sort(
		(a, b) => group(a).localeCompare(group(b)) || a.name.localeCompare(b.name) || 0
	);
}

/** How many things use each term of a list, and what those things are. */
export function usesOf(store: CleanupStore, list: TermList) {
	const counts = new Map<string, number>();
	const add = (id: string | null) => id && counts.set(id, (counts.get(id) ?? 0) + 1);

	if (list === 'types' || list === 'subtypes') {
		// Subjects that are or ever were one, each counted once.
		const seen = new Set<string>();
		for (const t of store.typeReveals) {
			const id = list === 'types' ? t.typeId : t.subtypeId;
			const key = `${id} ${t.entityId}`;
			if (!seen.has(key)) add(id);
			seen.add(key);
		}
		return { counts, one: 'subject' };
	}
	if (list === 'nameTypes') {
		for (const n of store.names) add(n.nameTypeId);
		return { counts, one: 'name' };
	}
	for (const f of store.facts) {
		if (list === 'kinds') add(f.kindId);
		if (list === 'relationships') add(f.relationshipTypeId);
		if (list === 'tags') f.tagIds.forEach(add);
	}
	return { counts, one: 'fact' };
}

/** Why a term has to stay, or null. These can still be renamed. */
export function keptBecause(store: CleanupStore, list: TermList, id: string): string | null {
	if (list === 'kinds') {
		const kind = store.kind(id);
		if (kind?.changesEntityType) return 'This Kind records a subject’s new type.';
		if (kind?.addsName) return 'This Kind records a subject’s new name.';
	}
	if (list === 'nameTypes') {
		const main = store.nameTypes.filter((n) => n.isMainName);
		if (main.length === 1 && main[0].id === id) return 'Every subject’s first name uses this.';
	}
	return null;
}

/** Why an unused type can't be deleted, or null. */
export function neededByKind(store: CleanupStore, list: TermList, id: string): string | null {
	if (list !== 'types') return null;
	const only = (ids: string[]) => ids.length === 1 && ids[0] === id;
	const kind = store.kinds.find((k) => only(k.subjectTypeIds) || only(k.aboutTypeIds));
	return kind ? `It’s the only type the ${kind.name} Kind is for.` : null;
}

/** Another term in the same list that already has this name. */
export function termNamed(store: CleanupStore, list: TermList, term: Term, name: string) {
	return termsOf(store, list).find(
		(t) =>
			t.id !== term.id && t.typeId === term.typeId && normalizeName(t.name) === normalizeName(name)
	);
}

/** The terms one can be merged into. A sub-type stays within its type. */
export function mergeTargets(store: CleanupStore, list: TermList, term: Term): Term[] {
	if (keptBecause(store, list, term.id)) return [];
	return termsOf(store, list).filter((t) => {
		const kind = list === 'kinds' ? store.kind(t.id) : null;
		// Facts of these two Kinds also record a type or a name, so others don't fit them.
		return (
			t.id !== term.id && t.typeId === term.typeId && !kind?.changesEntityType && !kind?.addsName
		);
	});
}

/** Whether a fact fills in what a Kind asks for, and nothing else. */
function fits(fact: Fact, kind: Kind) {
	const hasValue = fact.valueNumber !== null || fact.valueText !== null;
	return (
		(kind.valueType === 'number' || fact.valueNumber === null) &&
		(kind.valueType === 'text' || fact.valueText === null) &&
		(!kind.valueRequired || hasValue) &&
		kind.needsRelatedEntity === (fact.relatedEntityId !== null) &&
		kind.needsRelationshipType === (fact.relationshipTypeId !== null)
	);
}

export type TermMergePlan = {
	blocked: string | null; // why it can't go ahead
	moves: string; // what happens to the things that use it
	warnings: string[];
	// Sentences made by a template that will read differently.
	examples: { before: string; after: string }[];
	changed: number; // how many do
};

/** What merging one term into another would do. */
export function planTermMerge(
	store: CleanupStore,
	list: TermList,
	from: Term,
	into: Term
): TermMergePlan {
	const { counts, one } = usesOf(store, list);
	const n = counts.get(from.id) ?? 0;
	const warnings: string[] = [];
	let blocked: string | null = null;
	let rewritten: { before: string; after: string }[] = [];

	const reads = (facts: Fact[], change: Partial<Fact>) =>
		facts
			.map((f) => ({
				before: store.factSentence(f),
				after: store.factSentence({ ...f, ...change })
			}))
			.filter((s) => s.before !== s.after);

	if (list === 'kinds') {
		const facts = store.facts.filter((f) => f.kindId === from.id);
		const kind = store.kind(into.id)!;
		const textless = facts.filter((f) => !f.body).length;
		if (textless && !kind.textTemplate) {
			blocked = `${plural(textless, 'fact')} of this Kind ${textless === 1 ? 'has' : 'have'} no text, and ${into.name} doesn’t write a sentence from the fields. Add text first, or pick another Kind.`;
		} else {
			rewritten = reads(facts, { kindId: into.id });
		}
		const misfits = facts.filter((f) => !fits(f, kind)).length;
		if (misfits) {
			warnings.push(
				`${plural(misfits, 'fact')} ${misfits === 1 ? 'doesn’t' : 'don’t'} match the fields ${into.name} uses. Nothing is lost, but ${misfits === 1 ? 'it' : 'they'} will need editing.`
			);
		}
	}

	if (list === 'relationships') {
		const facts = store.facts.filter((f) => f.relationshipTypeId === from.id);
		rewritten = reads(facts, { relationshipTypeId: into.id });
	}

	if (list === 'types') {
		const subtypes = store.subtypesOf(from.id);
		if (subtypes.length) {
			const names = new Intl.ListFormat('en').format(subtypes.map((s) => s.name));
			warnings.push(
				`${subtypes.length === 1 ? 'Its sub-type moves' : 'Its sub-types move'} too: ${names}.`
			);
		}
		const many = (id: string) => store.entityTypes.find((t) => t.id === id)?.comesInMultiples;
		if (many(from.id) && !many(into.id)) {
			warnings.push(`The form won’t ask how many, because ${into.name} doesn’t use quantities.`);
		}
	}

	if (list === 'nameTypes') {
		const main = (id: string) => store.nameTypes.find((t) => t.id === id)?.isMainName;
		if (main(from.id) !== main(into.id)) {
			warnings.push(
				main(into.id)
					? 'Readers will see these as subjects’ main names.'
					: 'Readers will see these under “also known as”, not as main names.'
			);
		}
	}

	return {
		blocked,
		moves: n
			? `${plural(n, one)} will use ${into.name} instead.`
			: `Nothing uses ${from.name}, so it just goes away.`,
		warnings,
		examples: rewritten.slice(0, 3),
		changed: rewritten.length
	};
}
