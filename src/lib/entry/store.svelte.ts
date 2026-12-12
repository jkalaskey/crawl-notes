// TEMPORARY (Phase 3a): the prototype's state, kept in memory.
// In Phase 3b these methods talk to Supabase instead, and the save queue
// becomes real. The form and its components shouldn't need to change.
//
// `$state` (a Svelte feature) makes a value reactive: when it changes, every
// part of the page that shows it updates.

import { getContext, setContext } from 'svelte';
import * as mock from './mock';
import { normalizeName } from './similar';
import { factText } from './template';
import type { Entity, Fact, Kind, Tag, ValueType } from './types';

// Where the current book and chapter are remembered. In Phase 3b this moves
// to Justin's account, so phone and desktop agree.
const POSITION_KEY = 'crawl-notes:position';

let nextId = 1;
const newId = (prefix: string) => `${prefix}-new-${nextId++}`;

export type NewFact = Omit<Fact, 'id' | 'chapterId' | 'sequence' | 'sync'>;

// A half-filled form. Both live in the store, not in their pages, because a
// page forgets its own values when you leave it and the store doesn't.
// They reset when the page reloads, like the rest of the placeholder data.
// Phase 3b: also keep them on the device, so a reload doesn't lose them.
const emptyFactDraft = () => ({
	leadId: null as string | null, // the lead fact, when adding one grouped under it
	subjectId: null as string | null,
	kindId: null as string | null,
	aboutId: null as string | null,
	relationshipTypeId: '',
	newTypeId: '',
	newSubtypeId: '', // '' = no sub-type
	newName: '',
	newNameTypeId: '',
	valueInput: '',
	quantityInput: '1', // most things come one at a time
	body: '',
	tagIds: [] as string[]
});

const emptySubjectDraft = () => ({
	name: '',
	typeId: '',
	subtypeId: '', // '' = no sub-type
	internalName: '',
	notes: ''
});

export class EntryStore {
	books = mock.books;
	chapters = $state([...mock.chapters]);
	entityTypes = $state([...mock.entityTypes]);
	entitySubtypes = $state([...mock.entitySubtypes]);
	nameTypes = $state([...mock.nameTypes]);
	relationshipTypes = mock.relationshipTypes;
	entities = $state<Entity[]>([...mock.entities]);
	kinds = $state<Kind[]>([...mock.kinds]);
	tags = $state<Tag[]>([...mock.tags]);
	facts = $state<Fact[]>([...mock.facts]);

	// Every subject's id, least recently used first. Being created or being in
	// a saved fact (as its subject or its About) moves a subject to the end.
	// Phase 3b: work this out from when facts and subjects were created.
	private useOrder = $state<string[]>([]);

	chapterId = $state(mock.chapters.find((c) => c.id === 'b1-c4')!.id);

	// What's typed in the Log facts and New subject forms so far.
	factDraft = $state(emptyFactDraft());
	subjectDraft = $state(emptySubjectDraft());

	// After a save. The subject and the lead stay: the next fact is often
	// about the same one.
	clearFactDraft() {
		const { subjectId, leadId } = this.factDraft;
		Object.assign(this.factDraft, emptyFactDraft(), { subjectId, leadId });
	}

	clearSubjectDraft() {
		Object.assign(this.subjectDraft, emptySubjectDraft());
	}

	// "Log a fact" on the New subject screen: puts that subject in the fact
	// form. Anything else already filled in stays, so the screen asks first
	// when a fact is under way.
	startFactAbout(id: string) {
		this.factDraft.subjectId = id;
		// A fact can't point at its own subject.
		if (this.factDraft.aboutId === id) this.factDraft.aboutId = null;
	}

	// True while the fact form has a Kind picked: a fact is under way, so the
	// chapter bar asks before changing the chapter, on either screen. (The
	// subject alone doesn't count, since it stays after a save.)
	get factInProgress() {
		return this.factDraft.kindId !== null;
	}

	// Prototype only: pretend the connection is down, to see the unsynced state.
	offline = $state(false);

	constructor() {
		const saved = globalThis.localStorage?.getItem(POSITION_KEY);
		if (saved && this.chapters.some((c) => c.id === saved)) this.chapterId = saved;
		for (const entity of this.entities) this.markUsed(entity.id);
		for (const fact of this.facts) this.markFactUsed(fact);
	}

	private markUsed(id: string) {
		this.useOrder = [...this.useOrder.filter((other) => other !== id), id];
	}

	// The subject goes last, so it ends up ahead of the About.
	private markFactUsed(fact: Fact) {
		if (fact.relatedEntityId) this.markUsed(fact.relatedEntityId);
		this.markUsed(fact.entityId);
	}

	// All subjects, most recently used first. The pickers list them this way.
	get recentEntities() {
		return [...this.entities].sort(
			(a, b) => this.useOrder.indexOf(b.id) - this.useOrder.indexOf(a.id)
		);
	}

	get chapter() {
		return this.chapters.find((c) => c.id === this.chapterId)!;
	}

	get book() {
		return this.books.find((b) => b.id === this.chapter.bookId)!;
	}

	// All chapters in reading order: by book, then by place in the book.
	get orderedChapters() {
		const bookOrder = (id: string) => this.books.findIndex((b) => b.id === id);
		return [...this.chapters].sort(
			(a, b) => bookOrder(a.bookId) - bookOrder(b.bookId) || a.sortOrder - b.sortOrder
		);
	}

	setChapter(id: string) {
		this.chapterId = id;
		globalThis.localStorage?.setItem(POSITION_KEY, id);
	}

	// "Chapter 5" for a numbered chapter, the label itself otherwise ("Prologue").
	chapterLabel(id: string) {
		const { label } = this.chapters.find((c) => c.id === id)!;
		return /^\d+$/.test(label) ? `Chapter ${label}` : label;
	}

	// "Book 1 · Chapter 5"
	chapterName(id: string) {
		const chapter = this.chapters.find((c) => c.id === id)!;
		const book = this.books.find((b) => b.id === chapter.bookId)!;
		return `${book.label} · ${this.chapterLabel(id)}`;
	}

	// A book's chapters, in order.
	chaptersOf(bookId: string) {
		return this.chapters
			.filter((c) => c.bookId === bookId)
			.sort((a, b) => a.sortOrder - b.sortOrder);
	}

	// The label a new chapter at the end of a book most likely has: one more
	// than its highest numbered chapter ("13" after "12"), or "1" if it has none.
	nextChapterLabel(bookId: string) {
		const numbers = this.chaptersOf(bookId)
			.map((c) => c.label.trim())
			.filter((label) => /^\d+$/.test(label))
			.map(Number);
		return String(Math.max(0, ...numbers) + 1);
	}

	// Whether a book already has a chapter with this label. Case and extra
	// spaces don't count, matching the database's rule.
	chapterLabelTaken(bookId: string, label: string) {
		const key = label.trim().toLowerCase();
		return this.chaptersOf(bookId).some((c) => c.label.trim().toLowerCase() === key);
	}

	// Whether nothing points at a chapter yet: no facts, and no subject first
	// appears in it. Only an empty chapter can be removed.
	chapterIsEmpty(id: string) {
		return (
			!this.facts.some((f) => f.chapterId === id) &&
			!this.entities.some((e) => e.firstChapterId === id) &&
			!mock.earlierValues.some(([, , , , chapterId]) => chapterId === id)
		);
	}

	// A book's last chapter, if it can be removed: it's empty, and it isn't
	// the only chapter there is (there always has to be a current one).
	removableChapter(bookId: string) {
		const last = this.chaptersOf(bookId).at(-1);
		if (!last || this.chapters.length === 1 || !this.chapterIsEmpty(last.id)) return null;
		return last;
	}

	// Removes an empty last chapter, to undo adding one by mistake. If it's the
	// current chapter, the chapter before it (in reading order) becomes current.
	// Phase 3b: the database refuses to delete a chapter anything points at,
	// and a chapter still waiting in the save queue just leaves the queue.
	removeChapter(id: string) {
		const chapter = this.chapters.find((c) => c.id === id);
		if (!chapter || this.removableChapter(chapter.bookId)?.id !== id) return;
		if (this.chapterId === id) {
			const ordered = this.orderedChapters;
			const i = ordered.findIndex((c) => c.id === id);
			this.setChapter((ordered[i - 1] ?? ordered[i + 1]).id);
		}
		this.chapters.splice(this.chapters.indexOf(chapter), 1);
	}

	// Adds a chapter at the end of a book, for logging while reading.
	// Inserting one earlier in a book comes with the cleanup tools (Phase 4).
	// Phase 3b: the new chapter goes through the save queue ahead of the facts
	// logged in it, with its id made here, so it works without signal too.
	addChapter(bookId: string, label: string) {
		const last = this.chaptersOf(bookId).at(-1);
		const chapter = {
			id: newId('c'),
			bookId,
			sortOrder: (last?.sortOrder ?? 0) + 1,
			label: label.trim()
		};
		this.chapters.push(chapter);
		return chapter;
	}

	entity(id: string | null) {
		return this.entities.find((e) => e.id === id) ?? null;
	}

	typeName(id: string | null) {
		return this.entityTypes.find((t) => t.id === id)?.name ?? '';
	}

	// A type's sub-types. Empty when it has none.
	subtypesOf(typeId: string | null) {
		return this.entitySubtypes.filter((s) => s.typeId === typeId);
	}

	// Adds an entity type (the New subject screen's "+ New type").
	addType(name: string) {
		const type = { id: newId('t'), name: name.trim(), comesInMultiples: false };
		this.entityTypes.push(type);
		return type;
	}

	// Adds a name type (the fact form's "+ New name type"). Off the main-name
	// switch, so a new type shows under "also known as" for readers.
	addNameType(name: string) {
		const type = { id: newId('n'), name: name.trim(), isMainName: false };
		this.nameTypes.push(type);
		return type;
	}

	// Adds a sub-type to a type (the New subject screen's "+ New sub-type").
	addSubtype(typeId: string, name: string) {
		const subtype = { id: newId('s'), typeId, name: name.trim() };
		this.entitySubtypes.push(subtype);
		return subtype;
	}

	// How an entity's type reads in lists: "Character · [Subtype A]", or just
	// "Character" when there's no sub-type.
	typeLabel(entity: { typeId: string; subtypeId?: string | null }) {
		const subtype = this.entitySubtypes.find((s) => s.id === entity.subtypeId);
		const type = this.typeName(entity.typeId);
		return subtype ? `${type} · ${subtype.name}` : type;
	}

	kind(id: string | null) {
		return this.kinds.find((k) => k.id === id) ?? null;
	}

	// Whether a fact can have a quantity. The Kind has to allow one, and the
	// thing being counted has to be of a type that comes in multiples. That's
	// the About entity for a Kind that has one ("gains 5 of [Item A]"), or the
	// subject for a Kind that doesn't ("5 of [Mob A] appear"). Until About is
	// picked, the Kind alone decides.
	takesQuantity(kind: Kind | null, subject: Entity | null, about: Entity | null) {
		if (!kind?.hasQuantity) return false;
		const counted = kind.needsRelatedEntity ? about : subject;
		if (!counted) return true;
		return this.entityTypes.find((t) => t.id === counted.typeId)?.comesInMultiples ?? false;
	}

	// The last earlier value for the same subject, Kind and About entity.
	previousValue(entityId: string, kindId: string, aboutId: string | null) {
		const position = (chapterId: string) =>
			this.orderedChapters.findIndex((c) => c.id === chapterId);
		const here = position(this.chapterId);
		const earlier = [
			...mock.earlierValues.map(([e, k, a, value, chapterId]) => ({
				e,
				k,
				a,
				value,
				chapterId,
				seq: 0
			})),
			...this.facts
				.filter((f) => f.valueNumber !== null)
				.map((f) => ({
					e: f.entityId,
					k: f.kindId,
					a: f.relatedEntityId,
					value: f.valueNumber!,
					chapterId: f.chapterId,
					seq: f.sequence
				}))
		]
			.filter((v) => v.e === entityId && v.k === kindId && v.a === aboutId)
			.filter((v) => position(v.chapterId) < here)
			.sort((a, b) => position(a.chapterId) - position(b.chapterId) || a.seq - b.seq);
		return earlier.at(-1) ?? null;
	}

	// A saved fact's sentence: the typed text, or its Kind's template filled in.
	factSentence(fact: Fact) {
		const previous =
			fact.valueNumber !== null
				? this.previousValue(fact.entityId, fact.kindId, fact.relatedEntityId)
				: null;
		return (
			factText({
				template: this.kind(fact.kindId)?.textTemplate ?? null,
				body: fact.body,
				valueNumber: fact.valueNumber,
				valueText: fact.valueText,
				aboutName: this.entity(fact.relatedEntityId)?.name ?? null,
				relationshipName:
					this.relationshipTypes.find((r) => r.id === fact.relationshipTypeId)?.name ?? null,
				previousNumber: previous?.value ?? null,
				quantity: fact.quantity
			}) ?? ''
		);
	}

	// A new entity is revealed in the current chapter, from either screen.
	addEntity(
		name: string,
		typeId: string,
		subtypeId: string | null = null,
		details: { internalName?: string; notes?: string } = {}
	): Entity {
		const entity: Entity = {
			id: newId('e'),
			name: name.trim(),
			typeId,
			subtypeId,
			isNew: true,
			firstChapterId: this.chapterId,
			internalName: details.internalName?.trim() || undefined,
			notes: details.notes?.trim() || undefined
		};
		this.entities.push(entity);
		this.markUsed(entity.id);
		return entity;
	}

	// Whether a Kind is offered for subjects of a type. No types listed means every type.
	kindFits(kind: Kind, typeId: string) {
		return kind.subjectTypeIds.length === 0 || kind.subjectTypeIds.includes(typeId);
	}

	// Turns a Kind on or off for one subject type ("Edit list" in the Kind picker).
	setKindForType(kindId: string, typeId: string, on: boolean) {
		const kind = this.kind(kindId);
		if (!kind) return;
		const allTypes = this.entityTypes.map((t) => t.id);
		const current = kind.subjectTypeIds.length ? kind.subjectTypeIds : allTypes;
		const next = on ? [...new Set([...current, typeId])] : current.filter((id) => id !== typeId);
		// Back to every type: store it as "no types listed".
		kind.subjectTypeIds = next.length === allTypes.length ? [] : next;
	}

	addKind(
		name: string,
		valueType: ValueType,
		needsRelatedEntity: boolean,
		subjectTypeId: string
	): Kind {
		const kind: Kind = {
			id: newId('k'),
			name: name.trim(),
			description: '',
			valueType,
			valueRequired: false,
			needsRelatedEntity,
			needsRelationshipType: false,
			changesEntityType: false,
			addsName: false,
			hasQuantity: false,
			textTemplate: null,
			subjectTypeIds: [subjectTypeId],
			aboutTypeIds: []
		};
		this.kinds.push(kind);
		return kind;
	}

	findTag(name: string) {
		return this.tags.find((t) => normalizeName(t.name) === normalizeName(name)) ?? null;
	}

	addTag(name: string): Tag {
		const tag = { id: newId('g'), name: name.trim(), uses: 0 };
		this.tags.push(tag);
		return tag;
	}

	// A grouped fact goes in its lead's chapter, right after the lead's group.
	saveFact(input: NewFact) {
		const lead = input.parentFactId ? this.facts.find((f) => f.id === input.parentFactId) : null;
		const chapterId = lead?.chapterId ?? this.chapterId;
		const inChapter = this.facts.filter((f) => f.chapterId === chapterId);
		const fact: Fact = {
			...input,
			id: newId('f'),
			chapterId,
			sequence: Math.max(0, ...inChapter.map((f) => f.sequence)) + 1,
			sync: 'saving'
		};
		this.facts.push(fact);
		this.markFactUsed(fact);
		for (const id of fact.tagIds) {
			const tag = this.tags.find((t) => t.id === id);
			if (tag) tag.uses++;
		}
		this.sync(fact.id);
	}

	// Pretends to send a fact to the database. Offline, it stays queued.
	private sync(id: string) {
		setTimeout(() => {
			const fact = this.facts.find((f) => f.id === id);
			if (fact) fact.sync = this.offline ? 'unsynced' : 'saved';
		}, 700);
	}

	get unsyncedCount() {
		return this.facts.filter((f) => f.sync !== 'saved').length;
	}

	setOffline(value: boolean) {
		this.offline = value;
		if (!value) {
			for (const fact of this.facts) {
				if (fact.sync === 'unsynced') {
					fact.sync = 'saving';
					this.sync(fact.id);
				}
			}
		}
	}
}

// Both authoring screens share one store, handed down by their layout.
const KEY = Symbol('entry-store');
export const setEntryStore = (store: EntryStore) => setContext(KEY, store);
export const getEntryStore = () => getContext<EntryStore>(KEY);
