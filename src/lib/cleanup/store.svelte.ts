// What the cleanup screens can do: everything the entry form's store does,
// plus looking things up and changing what's already saved.
//
// Changes work like any other save: run() puts them in the queue and shows
// them right away. What each one does on screen is in the entry store's
// apply(), next to the rest. The database's side is in
// supabase/migrations/…_edit_functions.sql.

import { getContext, setContext } from 'svelte';
import { swapId } from '#lib/entry/queue.svelte.ts';
import { emptyFactDraft, EntryStore, factArgs, type FactDraft } from '#lib/entry/store.svelte.ts';
import { newId } from '#lib/entry/id.ts';
import type { Chapter, Fact, FactEdit } from '#lib/entry/types.ts';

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
	//
	// PROTOTYPE: setReleased, insertChapter, and updateChapter only change
	// what's on screen. Once the Books screen is approved, each becomes a save
	// through the queue, like the changes above.

	/** Shows or hides everything in a book for readers. */
	setReleased(bookId: string, isReleased: boolean) {
		const book = this.books.find((b) => b.id === bookId);
		if (book) book.isReleased = isReleased;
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

	// A book's chapters with one of them (or a new one) put after another.
	private withChapterAfter(chapter: Chapter, afterId: string) {
		const order = this.chaptersOf(chapter.bookId).filter((c) => c.id !== chapter.id);
		order.splice(order.findIndex((c) => c.id === afterId) + 1, 0, chapter);
		return order;
	}

	/**
	 * The new numbers for every numbered chapter after this one, when its own
	 * number changes: they all go up or down by as much as it does. A new
	 * chapter (id is null) that takes a number already in use pushes the rest
	 * up by one. Null when there's nothing to renumber, or when two chapters
	 * would end up with the same number.
	 */
	renumbering(bookId: string, id: string | null, label: string, afterId: string) {
		if (!isNumber(label)) return null;
		const old = this.chapters.find((c) => c.id === id);
		const chapter = { id: id ?? '', bookId, sortOrder: 0, label: label.trim() };
		const order = this.withChapterAfter(chapter, afterId);

		let by = 0;
		if (old && isNumber(old.label)) by = Number(label) - Number(old.label);
		else if (order.some((c) => c !== chapter && this.sameLabel(c.label, label))) by = 1;
		const later = order.slice(order.indexOf(chapter) + 1).filter((c) => isNumber(c.label));
		if (!by || !later.length) return null;

		const changes = later.map((c) => ({ id: c.id, from: c.label, to: Number(c.label) + by }));
		const newLabels = new Map(changes.map((c) => [c.id, String(c.to)]));
		const all = order.map((c) => (newLabels.get(c.id) ?? c.label).trim().toLowerCase());
		if (changes.some((c) => c.to < 0) || new Set(all).size < all.length) return null;
		return changes.map((c) => ({ ...c, to: String(c.to) }));
	}

	private sameLabel = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

	/**
	 * Adds a chapter anywhere in a book, and returns its id. `renumber` also
	 * gives the chapters after it their new numbers (see renumbering).
	 */
	insertChapter(bookId: string, label: string, afterId: string, renumber = false) {
		const changes = renumber ? this.renumbering(bookId, null, label, afterId) : null;
		const chapter: Chapter = { id: newId(), bookId, sortOrder: 0, label: label.trim() };
		const order = this.withChapterAfter(chapter, afterId);
		this.chapters.push(chapter);
		this.reorder(order);
		this.relabel(changes);
		return chapter.id;
	}

	/** Renames a chapter and puts it after another one. Its facts stay in it. */
	updateChapter(id: string, label: string, afterId: string, renumber = false) {
		const chapter = this.chapters.find((c) => c.id === id);
		if (!chapter) return;
		const changes = renumber ? this.renumbering(chapter.bookId, id, label, afterId) : null;
		chapter.label = label.trim();
		this.reorder(this.withChapterAfter(chapter, afterId));
		this.relabel(changes);
	}

	private reorder(order: Chapter[]) {
		const places = new Map(order.map((c, i) => [c.id, i]));
		for (const c of this.chapters) c.sortOrder = places.get(c.id) ?? c.sortOrder;
	}

	private relabel(changes: { id: string; to: string }[] | null) {
		const labels = new Map(changes?.map((c) => [c.id, c.to]));
		for (const c of this.chapters) c.label = labels.get(c.id) ?? c.label;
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
}

const isNumber = (label: string) => /^\d+$/.test(label.trim());

const KEY = Symbol('cleanup-store');
export const setCleanupStore = (store: CleanupStore) => setContext(KEY, store);
export const getCleanupStore = () => getContext<CleanupStore>(KEY);
