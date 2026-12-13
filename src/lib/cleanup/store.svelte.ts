// What the cleanup screens can do: everything the entry form's store does,
// plus looking things up and changing what's already saved.
//
// Changes work like any other save: run() puts them in the queue and shows
// them right away. What each one does on screen is in the entry store's
// apply(), next to the rest. The database's side is in
// supabase/migrations/…_edit_functions.sql and …_chapter_functions.sql.

import { getContext, setContext } from 'svelte';
import { swapId } from '#lib/entry/queue.svelte.ts';
import {
	emptyFactDraft,
	EntryStore,
	factArgs,
	isNumber,
	type FactDraft
} from '#lib/entry/store.svelte.ts';
import { newId } from '#lib/entry/id.ts';
import { normalizeName } from '#lib/entry/similar.ts';
import type { Fact, FactEdit } from '#lib/entry/types.ts';

import { sameName, sameType, type MergeChoices } from './mergeSubjects';
import type { TermList } from './terms';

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
	// What's typed on the Search screen, so it's still there on the way back.
	search = $state({ query: '', typeId: '' });

	// The Edit fact dialog's form. It lives here so that a tag or name type
	// added in it keeps working if the database already had one (see below).
	factEdit = $state({
		id: null as string | null,
		draft: emptyFactDraft(),
		chapterId: '',
		supersedesId: null as string | null
	});

	protected override settleMismatch(oldId: string, id: string | null) {
		if (id) Object.assign(this.factEdit, swapId(this.factEdit, oldId, id));
		super.settleMismatch(oldId, id);
	}

	// --- Looking things up ---

	/** What a subject was until a fact, or null if the fact is the first to say. */
	typeBefore(entityId: string, fact: Fact) {
		const here = this.position(fact.chapterId);
		return (
			this.typesOf(entityId)
				.filter((t) => t.factId !== fact.id && this.position(t.chapterId) <= here)
				.at(-1) ?? null
		);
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

	/** The newer fact that replaces this one inside the story, if any. */
	replacedBy(id: string) {
		return this.facts.find((f) => f.supersedesFactId === id) ?? null;
	}

	/**
	 * Facts that one at `place` could replace: earlier ones about the same
	 * subject that nothing else replaces yet. Same Kind first, then newest first.
	 */
	replaceable(
		id: string,
		subjectId: string | null,
		kindId: string | null,
		place: { chapterId: string; sequence: number }
	) {
		const here = this.position(place.chapterId);
		const isEarlier = (f: Fact) => {
			const there = this.position(f.chapterId);
			return there < here || (there === here && f.sequence < place.sequence);
		};
		const found = this.facts.filter(
			(f) =>
				f.id !== id &&
				f.entityId === subjectId &&
				isEarlier(f) &&
				[null, id].includes(this.replacedBy(f.id)?.id ?? null)
		);
		return this.sortFacts(found)
			.reverse()
			.sort((a, b) => Number(b.kindId === kindId) - Number(a.kindId === kindId));
	}

	/** Whether a fact's type stays with its subject after the fact is deleted. */
	keepsType(fact: Fact) {
		const type = this.typeReveals.find((t) => t.factId === fact.id);
		return !!type && this.isOnlyFirstType(type);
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

	// A new edit holds everything the last one did, so one the database refused
	// is no longer needed. The same goes for a deletion.
	private dropRefusedEdits(id: string) {
		for (const job of this.refusedJobs) {
			const isEdit = job.fn === 'update_fact' || job.fn === 'update_entity';
			if (isEdit && job.args.p_id === id) this.queue.remove(job.key);
		}
	}

	/**
	 * Saves changes to a fact. Moving it to another chapter puts it at the end
	 * of that one, and takes the facts grouped under it along.
	 */
	updateFact(id: string, edit: FactEdit) {
		if (!this.fact(id)) return;
		this.dropRefusedEdits(id);
		this.run('update_fact', {
			p_id: id,
			p_chapter_id: edit.chapterId,
			p_supersedes_fact_id: edit.supersedesFactId ?? undefined,
			...factArgs(edit)
		});
	}

	/** Whether a fact can be deleted: no other fact is grouped under it or replaces it. */
	canDelete(id: string) {
		return !this.groupOf(id).length && !this.replacedBy(id);
	}

	/** Deletes a fact, with the name or type it recorded. */
	deleteFact(id: string) {
		if (!this.fact(id) || !this.canDelete(id)) return;
		this.dropRefusedEdits(id);
		this.run('delete_fact', { p_id: id });
		this.tidyDraft(); // the entry form may have been adding facts under it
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
		const name = this.firstName(id);
		if (!name) return;
		this.dropRefusedEdits(id);
		this.run('update_entity', {
			p_id: id,
			p_name_id: name.id,
			p_name: edit.name.trim(),
			p_display_name_id: edit.displayNameId,
			p_chapter_id: edit.chapterId,
			// Left out when a type change took the place of its first type.
			p_entity_type_id: this.firstType(id) ? edit.typeId : undefined,
			p_entity_subtype_id: edit.subtypeId ?? undefined,
			p_internal_name: edit.internalName.trim() || undefined,
			p_notes: edit.notes.trim() || undefined
		});
	}

	/** Whether any fact is about a subject or points at it. */
	isInFacts(entityId: string) {
		return this.facts.some((f) => f.entityId === entityId || f.relatedEntityId === entityId);
	}

	/** Deletes a subject added by mistake. Not once facts involve it. */
	deleteSubject(id: string) {
		if (this.isInFacts(id)) return;
		this.dropRefusedEdits(id);
		this.run('delete_entity', { p_id: id });
		this.tidyDraft(); // the entry form may have had it picked
	}

	// --- Books and chapters ---

	/** Shows or hides everything in a book for readers. */
	setReleased(bookId: string, isReleased: boolean) {
		this.run('set_book_released', { p_id: bookId, p_is_released: isReleased });
	}

	/**
	 * Where a new chapter most likely goes: a numbered one before the chapter
	 * that has its number now, or the next higher one. Anything else goes at the
	 * end. Returns the chapter it goes after, or '' for first in the book.
	 */
	placeForLabel(bookId: string, label: string) {
		const chapters = this.chaptersOf(bookId);
		const next = isNumber(label)
			? chapters.findIndex((c) => isNumber(c.label) && Number(c.label) >= Number(label))
			: -1;
		const after = next === -1 ? chapters.length - 1 : next - 1;
		return chapters[after]?.id ?? '';
	}

	/**
	 * Adds a chapter anywhere in a book, and returns its id. `renumber` also
	 * gives the chapters after it their new numbers (see renumbering).
	 */
	insertChapter(bookId: string, label: string, afterId: string, renumber = false) {
		const id = newId();
		this.run('insert_chapter', {
			p_id: id,
			p_book_id: bookId,
			p_label: label.trim(),
			p_after_id: afterId || undefined, // left out: first in the book
			p_renumber: renumber && this.renumbering(bookId, null, label, afterId) !== null
		});
		return id;
	}

	/** Renames a chapter and puts it after another one. Its facts stay in it. */
	updateChapter(id: string, label: string, afterId: string, renumber = false) {
		const chapter = this.chapters.find((c) => c.id === id);
		if (!chapter) return;
		this.run('update_chapter', {
			p_id: id,
			p_label: label.trim(),
			p_after_id: afterId || undefined,
			p_renumber: renumber && this.renumbering(chapter.bookId, id, label, afterId) !== null
		});
	}

	/**
	 * What putting a chapter somewhere else would break that's fine now: facts
	 * that would come before a subject in them first appears (early), and facts
	 * that would come before the fact they replace.
	 */
	moveProblems(id: string, afterId: string) {
		const chapter = this.chapters.find((c) => c.id === id);
		if (!chapter) return { early: 0, replaces: 0 };
		const order = this.withChapterAfter(chapter, afterId).map((c) => c.id);
		const book = this.books.findIndex((b) => b.id === chapter.bookId) * 1000;

		const now = (chapterId: string | undefined) => this.position(chapterId);
		const then = (chapterId: string | undefined) => {
			const place = order.indexOf(chapterId ?? '');
			return place === -1 ? now(chapterId) : book + place;
		};
		const isEarly = (f: Fact, place: typeof now) =>
			[f.entityId, f.relatedEntityId].some(
				(e) => e !== null && place(f.chapterId) < place(this.firstName(e)?.chapterId)
			);
		const isBeforeReplaced = (f: Fact, place: typeof now) => {
			const older = this.fact(f.supersedesFactId);
			return older !== null && place(f.chapterId) < place(older.chapterId);
		};
		return {
			early: this.facts.filter((f) => isEarly(f, then) && !isEarly(f, now)).length,
			replaces: this.facts.filter((f) => isBeforeReplaced(f, then) && !isBeforeReplaced(f, now))
				.length
		};
	}

	/** Whether a chapter can be deleted: it's empty, and it isn't the only one there is. */
	canDeleteChapter(id: string) {
		return this.chapters.length > 1 && this.chapterIsEmpty(id);
	}

	/** Deletes an empty chapter. If it's the current one, its neighbor becomes current. */
	deleteChapter(id: string) {
		if (!this.canDeleteChapter(id)) return;
		if (this.chapterId === id) {
			const ordered = this.orderedChapters;
			const i = ordered.findIndex((c) => c.id === id);
			this.setChapter((ordered[i - 1] ?? ordered[i + 1]).id);
		}
		this.run('remove_chapter', { p_id: id });
	}

	// --- Merging subjects and terms ---
	//
	// PROTOTYPE: everything from here on only changes what's on screen. Once the
	// screens are approved, each becomes a save through the queue, like the
	// changes above.

	/** Merges one subject into another. See mergeSubjects.ts for what's kept. */
	mergeSubjects(fromId: string, intoId: string, choices: MergeChoices) {
		const from = this.entity(fromId);
		const into = this.entity(intoId);
		if (!from || !into) return;

		// What it was given when it was added: kept, or only repeats what's there.
		for (const name of this.namesOf(fromId).filter((n) => !n.factId)) {
			const same = sameName(this, name, intoId);
			if (same && this.inStoryOrder(name, same) < 0) same.chapterId = name.chapterId;
			const nameTypeId = same ? '' : choices.names[name.id];
			if (nameTypeId) name.nameTypeId = nameTypeId;
			else this.names = this.names.filter((n) => n.id !== name.id);
		}
		for (const type of this.typesOf(fromId).filter((t) => !t.factId)) {
			const same = sameType(this, type, intoId);
			if (same && this.inStoryOrder(type, same) < 0) same.chapterId = type.chapterId;
			if (same || !choices.types[type.chapterId]) {
				this.typeReveals = this.typeReveals.filter((t) => t !== type);
			}
		}

		// Everything left moves. A subject has one type per chapter, so a type
		// that moves takes the place of the one there.
		for (const type of this.typesOf(fromId)) {
			this.typeReveals = this.typeReveals.filter(
				(t) => !(t.entityId === intoId && t.chapterId === type.chapterId)
			);
			type.entityId = intoId;
		}
		for (const name of this.namesOf(fromId)) {
			Object.assign(name, { entityId: intoId, isDisplay: false });
		}
		for (const fact of this.facts) {
			if (fact.entityId === fromId) fact.entityId = intoId;
			if (fact.relatedEntityId === fromId) fact.relatedEntityId = intoId;
		}

		// Its private label and notes are added to the other's notes.
		const label = into.internalName ? from.internalName : undefined;
		into.internalName ??= from.internalName;
		into.notes = [into.notes, label, from.notes].filter(Boolean).join('\n\n') || undefined;

		this.entities = this.entities.filter((e) => e.id !== fromId);
		this.swapInDrafts(fromId, intoId);
		this.refreshSubject(intoId);
	}

	renameTerm(list: TermList, id: string, name: string, inverseName?: string) {
		const term = this.termList(list).find((t) => t.id === id);
		if (!term) return;
		term.name = name.trim();
		if (inverseName?.trim() && 'inverseName' in term) term.inverseName = inverseName.trim();
	}

	/** Moves everything that uses one term to another, then removes it. */
	mergeTerm(list: TermList, fromId: string, intoId: string) {
		const swap = (ids: string[]) => [...new Set(ids.map((id) => (id === fromId ? intoId : id)))];

		if (list === 'types') {
			for (const subtype of this.subtypesOf(fromId)) {
				const same = this.subtypesOf(intoId).find(
					(s) => normalizeName(s.name) === normalizeName(subtype.name)
				);
				if (same) this.mergeTerm('subtypes', subtype.id, same.id);
				else subtype.typeId = intoId;
			}
			for (const t of this.typeReveals) if (t.typeId === fromId) t.typeId = intoId;
			for (const kind of this.kinds) {
				kind.subjectTypeIds = swap(kind.subjectTypeIds);
				kind.aboutTypeIds = swap(kind.aboutTypeIds);
			}
		}
		if (list === 'subtypes') {
			for (const t of this.typeReveals) if (t.subtypeId === fromId) t.subtypeId = intoId;
		}
		if (list === 'kinds') {
			const into = this.kind(intoId)!;
			for (const fact of this.facts.filter((f) => f.kindId === fromId)) {
				fact.kindId = intoId;
				// Offer the Kind for every type its facts are about. (An empty list
				// already means every type.)
				const widen = (ids: string[], entityId: string | null) => {
					const typeId = this.entity(entityId)?.typeId;
					if (ids.length && typeId && !ids.includes(typeId)) ids.push(typeId);
				};
				widen(into.subjectTypeIds, fact.entityId);
				widen(into.aboutTypeIds, fact.relatedEntityId);
			}
		}
		if (list === 'nameTypes') {
			for (const n of this.names) if (n.nameTypeId === fromId) n.nameTypeId = intoId;
		}
		if (list === 'relationships') {
			for (const f of this.facts) {
				if (f.relationshipTypeId === fromId) f.relationshipTypeId = intoId;
			}
		}
		if (list === 'tags') {
			for (const f of this.facts) if (f.tagIds.includes(fromId)) f.tagIds = swap(f.tagIds);
			const into = this.tags.find((t) => t.id === intoId);
			if (into) into.uses = this.facts.filter((f) => f.tagIds.includes(intoId)).length;
		}

		this.removeTerm(list, fromId);
		this.swapInDrafts(fromId, intoId);
		for (const entity of this.entities) this.refreshSubject(entity.id);
	}

	/** Deletes a term nothing uses. */
	deleteTerm(list: TermList, id: string) {
		if (list === 'types') {
			this.entitySubtypes = this.entitySubtypes.filter((s) => s.typeId !== id);
			for (const kind of this.kinds) {
				kind.subjectTypeIds = kind.subjectTypeIds.filter((t) => t !== id);
				kind.aboutTypeIds = kind.aboutTypeIds.filter((t) => t !== id);
			}
		}
		this.removeTerm(list, id);
		this.tidyDraft();
	}

	private termList(list: TermList): { id: string; name: string }[] {
		return {
			types: this.entityTypes,
			subtypes: this.entitySubtypes,
			kinds: this.kinds,
			nameTypes: this.nameTypes,
			relationships: this.relationshipTypes,
			tags: this.tags
		}[list];
	}

	private removeTerm(list: TermList, id: string) {
		const terms = this.termList(list);
		terms.splice(
			terms.findIndex((t) => t.id === id),
			1
		);
	}

	// A half-filled form that uses something merged away uses the other one now.
	private swapInDrafts(oldId: string, newId: string) {
		Object.assign(this.factDraft, swapId(this.factDraft, oldId, newId));
		Object.assign(this.subjectDraft, swapId(this.subjectDraft, oldId, newId));
		// A fact can't point at its own subject.
		if (this.factDraft.aboutId === this.factDraft.subjectId) this.factDraft.aboutId = null;
		this.tidyDraft();
	}
}

const KEY = Symbol('cleanup-store');
export const setCleanupStore = (store: CleanupStore) => setContext(KEY, store);
export const getCleanupStore = () => getContext<CleanupStore>(KEY);
