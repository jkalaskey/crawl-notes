// Works out what merging one subject into another would do, so the Merge
// dialog can show it before anything happens. The change itself is
// mergeSubjects() in store.svelte.ts.
//
// `from` goes away and `into` stays. Every fact moves, with the name or type
// it recorded. What's left is what `from` was given when it was added: its
// first name and type. Those can be kept or not, because only Justin knows
// whether it was a typo ("Test Charcter") or a real step in the story (a
// stranger who turns out to be someone known).

import { normalizeName, similarity } from '#lib/entry/similar.ts';
import type { Entity, Fact, SubjectName, TypeReveal } from '#lib/entry/types.ts';
import type { CleanupStore } from './store.svelte';

// Names at least this alike are taken for a misspelling, so they start on "Don't keep".
const MISSPELLING = 0.45;

// What to do with each thing `from` was given when it was added.
export type MergeChoices = {
	names: Record<string, string>; // the name's id → the name type to keep it as, '' = don't keep
	types: Record<string, boolean>; // the type's chapter id → keep it
};

export type SubjectMergePlan = {
	// Reasons it can't go ahead yet.
	between: Fact[]; // facts that link the two: a subject can't point at itself
	clashes: string[]; // chapters where facts change the type of both
	// What moves.
	about: Fact[];
	mentions: Fact[];
	// What there is to decide, and where each choice starts.
	names: SubjectName[];
	types: TypeReveal[];
	defaults: MergeChoices;
};

const withoutFact = <T extends { factId: string | null }>(list: T[]) =>
	list.filter((item) => !item.factId);

/** The name of `into` that a name of `from` only repeats, if there is one. */
export function sameName(store: CleanupStore, name: SubjectName, intoId: string) {
	return store.namesOf(intoId).find(
		(n) =>
			normalizeName(n.name) === normalizeName(name.name) &&
			// A name a fact recorded can't move to an earlier chapter than its fact.
			(!n.factId || store.position(n.chapterId) <= store.position(name.chapterId))
	);
}

/** The type of `into` that a type of `from` only repeats, if there is one. */
export function sameType(store: CleanupStore, type: TypeReveal, intoId: string) {
	const types = store.typesOf(intoId);
	const here = store.position(type.chapterId);
	const until = types.filter((t) => store.position(t.chapterId) <= here).at(-1);
	if (until) {
		const adds = type.subtypeId !== null && type.subtypeId !== until.subtypeId;
		return until.typeId === type.typeId && !adds ? until : undefined;
	}
	// `from` appears earlier, so it has to match exactly: anything more would
	// be shown to readers too soon.
	const first = types[0];
	return first &&
		!first.factId &&
		first.typeId === type.typeId &&
		first.subtypeId === type.subtypeId
		? first
		: undefined;
}

export function planSubjectMerge(
	store: CleanupStore,
	from: Entity,
	into: Entity
): SubjectMergePlan {
	const ids = [from.id, into.id];
	const between = store.facts.filter(
		(f) => ids.includes(f.entityId) && ids.includes(f.relatedEntityId ?? '')
	);

	const factTypes = (id: string) => store.typesOf(id).filter((t) => t.factId);
	const clashes = factTypes(from.id)
		.map((t) => t.chapterId)
		.filter((chapterId) => factTypes(into.id).some((t) => t.chapterId === chapterId));

	const names = withoutFact(store.namesOf(from.id)).filter((n) => !sameName(store, n, into.id));
	const types = withoutFact(store.typesOf(from.id)).filter(
		(t) =>
			!sameType(store, t, into.id) &&
			// A type change already recorded there wins.
			!factTypes(into.id).some((other) => other.chapterId === t.chapterId)
	);

	const intoNames = store.namesOf(into.id);
	const intoStarts = store.position(store.typesOf(into.id)[0]?.chapterId);
	return {
		between,
		clashes,
		about: store.facts.filter((f) => f.entityId === from.id),
		mentions: store.facts.filter((f) => f.relatedEntityId === from.id),
		names,
		types,
		defaults: {
			names: Object.fromEntries(
				names.map((n) => {
					const misspelled = intoNames.some((o) => similarity(o.name, n.name) >= MISSPELLING);
					return [n.id, misspelled ? '' : n.nameTypeId];
				})
			),
			// What it was before `into` appears is part of the story. Later, it's
			// more likely a wrong pick.
			types: Object.fromEntries(
				types.map((t) => [t.chapterId, store.position(t.chapterId) < intoStarts])
			)
		}
	};
}

/** Facts that would come before the merged subject first appears. */
export function earlyFacts(
	store: CleanupStore,
	plan: SubjectMergePlan,
	choices: MergeChoices,
	from: Entity,
	into: Entity
) {
	const kept = store
		.namesOf(from.id)
		.filter((n) => n.factId || choices.names[n.id] || sameName(store, n, into.id));
	const starts = Math.min(
		...[...store.namesOf(into.id), ...kept].map((n) => store.position(n.chapterId))
	);
	return [...plan.about, ...plan.mentions].filter((f) => store.position(f.chapterId) < starts);
}
