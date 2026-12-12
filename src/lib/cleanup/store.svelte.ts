// What the cleanup screens can do: everything the entry form's store does,
// plus looking things up and changing what's already saved.
//
// PROTOTYPE: the changes below only happen in memory. Once the screens are
// approved, each one becomes a save through the queue, like saveFact().

import { getContext, setContext } from 'svelte';
import { emptyFactDraft, EntryStore, type FactDraft } from '#lib/entry/store.svelte.ts';
import type { Fact, NewFact } from '#lib/entry/types.ts';

// One of a subject's names. `factId` is the "New name" fact that recorded
// it; a subject's first name has none.
export type SubjectName = {
	id: string;
	entityId: string;
	name: string;
	nameTypeId: string;
	chapterId: string;
	isDisplay: boolean; // the name these screens show
	factId: string | null;
};

// What a subject is from some chapter on. `factId` is the "Subject type
// change" fact that recorded it; a subject's first type has none.
export type TypeReveal = {
	id: string;
	entityId: string;
	typeId: string;
	subtypeId: string | null;
	chapterId: string;
	factId: string | null;
};

// What the Edit subject dialog can change.
export type SubjectEdit = {
	name: string; // its first name
	displayNameId: string;
	chapterId: string; // where it first appears
	typeId: string; // its first type
	subtypeId: string | null;
	internalName: string;
	notes: string;
};

export class CleanupStore extends EntryStore {
	names = $state<SubjectName[]>([]);
	typeReveals = $state<TypeReveal[]>([]);

	// What's typed on the Search screen, so it's still there on the way back.
	search = $state({ query: '', typeId: '' });

	// --- Looking things up ---

	private inStoryOrder = (a: { chapterId: string }, b: { chapterId: string }) =>
		this.position(a.chapterId) - this.position(b.chapterId);

	fact(id: string | null) {
		return this.facts.find((f) => f.id === id) ?? null;
	}

	/** A subject's names, oldest first. */
	namesOf(entityId: string) {
		return this.names.filter((n) => n.entityId === entityId).sort(this.inStoryOrder);
	}

	/** A subject's types, oldest first. */
	typesOf(entityId: string) {
		return this.typeReveals.filter((t) => t.entityId === entityId).sort(this.inStoryOrder);
	}

	/** What a subject was until a fact, or null if the fact is the first to say. */
	typeBefore(entityId: string, fact: Fact) {
		const here = this.position(fact.chapterId);
		return (
			this.typesOf(entityId)
				.filter((t) => t.factId !== fact.id && this.position(t.chapterId) <= here)
				.at(-1) ?? null
		);
	}

	/** The facts grouped under a lead fact. */
	groupOf(factId: string) {
		return this.facts
			.filter((f) => f.parentFactId === factId)
			.sort((a, b) => a.sequence - b.sequence);
	}

	/** Facts in the order they happen. Grouped facts come right after their lead. */
	sortFacts(facts: Fact[]) {
		const place = (f: Fact) => this.fact(f.parentFactId)?.sequence ?? f.sequence;
		return [...facts].sort(
			(a, b) =>
				this.inStoryOrder(a, b) ||
				place(a) - place(b) ||
				Number(!!a.parentFactId) - Number(!!b.parentFactId) ||
				a.sequence - b.sequence
		);
	}

	// --- Changing a fact ---

	/** A saved fact, as the form's fields show it. */
	draftFrom(fact: Fact): FactDraft {
		const name = this.names.find((n) => n.factId === fact.id);
		const type = this.typeReveals.find((t) => t.factId === fact.id);
		return {
			...emptyFactDraft(),
			leadId: fact.parentFactId,
			subjectId: fact.entityId,
			kindId: fact.kindId,
			aboutId: fact.relatedEntityId,
			relationshipTypeId: fact.relationshipTypeId ?? '',
			newTypeId: type?.typeId ?? '',
			newSubtypeId: type?.subtypeId ?? '',
			newName: name?.name ?? '',
			newNameTypeId: name?.nameTypeId ?? '',
			valueInput: String(fact.valueNumber ?? fact.valueText ?? ''),
			quantityInput: String(fact.quantity ?? 1),
			body: fact.body ?? '',
			tagIds: [...fact.tagIds]
		};
	}

	/**
	 * Saves changes to a fact. Moving it to another chapter puts it at the end
	 * of that one, and takes the facts grouped under it along.
	 */
	updateFact(id: string, input: NewFact, chapterId: string) {
		const fact = this.fact(id);
		if (!fact) return;
		const subjectBefore = fact.entityId;
		const { newTypeId, newSubtypeId, newName, newNameTypeId, ...fields } = input;

		if (chapterId !== fact.chapterId) {
			for (const moved of [fact, ...this.groupOf(id)]) {
				const others = this.facts.filter((f) => f.chapterId === chapterId);
				moved.sequence = Math.max(0, ...others.map((f) => f.sequence)) + 1;
				moved.chapterId = chapterId;
			}
		}
		Object.assign(fact, fields);

		// The name or type this fact records changes with it.
		const name = this.names.find((n) => n.factId === id);
		if (newName && newNameTypeId) {
			const values = {
				entityId: fact.entityId,
				name: newName,
				nameTypeId: newNameTypeId,
				chapterId
			};
			if (name) Object.assign(name, values);
			else {
				this.names.push({ id: crypto.randomUUID(), isDisplay: false, factId: id, ...values });
			}
		} else if (name) this.names = this.names.filter((n) => n !== name);

		const type = this.typeReveals.find((t) => t.factId === id);
		if (newTypeId) {
			const values = {
				entityId: fact.entityId,
				typeId: newTypeId,
				subtypeId: newSubtypeId,
				chapterId
			};
			if (type) Object.assign(type, values);
			else this.typeReveals.push({ id: crypto.randomUUID(), factId: id, ...values });
		} else if (type) this.typeReveals = this.typeReveals.filter((t) => t !== type);

		this.refreshSubject(subjectBefore);
		this.refreshSubject(fact.entityId);
	}

	/** Deletes a fact, with the name or type it recorded. Not while others are grouped under it. */
	deleteFact(id: string) {
		const fact = this.fact(id);
		if (!fact || this.groupOf(id).length) return;
		this.facts = this.facts.filter((f) => f.id !== id);
		this.names = this.names.filter((n) => n.factId !== id);
		this.typeReveals = this.typeReveals.filter((t) => t.factId !== id);
		this.refreshSubject(fact.entityId);
	}

	// --- Changing a subject ---

	/** Its first name and type: the ones given when it was added, not by a fact. */
	firstName(entityId: string) {
		return this.namesOf(entityId).find((n) => !n.factId) ?? null;
	}

	firstType(entityId: string) {
		return this.typesOf(entityId).find((t) => !t.factId) ?? null;
	}

	updateSubject(id: string, edit: SubjectEdit) {
		const entity = this.entity(id);
		if (!entity) return;
		const name = this.firstName(id);
		if (name) Object.assign(name, { name: edit.name.trim(), chapterId: edit.chapterId });
		const type = this.firstType(id);
		if (type) {
			Object.assign(type, {
				typeId: edit.typeId,
				subtypeId: edit.subtypeId,
				chapterId: edit.chapterId
			});
		}
		for (const n of this.names) if (n.entityId === id) n.isDisplay = n.id === edit.displayNameId;
		entity.internalName = edit.internalName.trim() || undefined;
		entity.notes = edit.notes.trim() || undefined;
		this.refreshSubject(id);
	}

	// Works out what the lists show for a subject from its names and types.
	private refreshSubject(id: string) {
		const entity = this.entity(id);
		if (!entity) return;
		const names = this.namesOf(id);
		const type = this.typesOf(id).at(-1);
		entity.name = (names.find((n) => n.isDisplay) ?? names.at(-1))?.name ?? entity.name;
		entity.firstChapterId = names[0]?.chapterId ?? entity.firstChapterId;
		if (type) {
			entity.typeId = type.typeId;
			entity.subtypeId = type.subtypeId;
			entity.typeChapterId = type.chapterId;
		}
	}
}

const KEY = Symbol('cleanup-store');
export const setCleanupStore = (store: CleanupStore) => setContext(KEY, store);
export const getCleanupStore = () => getContext<CleanupStore>(KEY);
