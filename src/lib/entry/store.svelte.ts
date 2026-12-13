// The authoring screens' shared memory: everything loaded from Supabase, plus
// what's being typed.
//
// Saving works the same way everywhere. A method like saveFact() calls run(),
// which does two things:
//   1. hands the save to the queue, which keeps it on this device until the
//      database has it (queue.svelte.ts)
//   2. applies it here right away, so the screen never waits for the network
//
// `$state` (a Svelte feature) makes a value reactive: when it changes, every
// part of the page that shows it updates.

import { getContext, setContext } from 'svelte';
// IDs are made here, before saving, so a retried save can't add a row twice.
import { newId } from './id';
import { swapId, type DeviceStorage, type Job, type SaveArgs, type SaveName } from './queue.svelte';
import type { SaveQueue } from './queue.svelte';
import { normalizeName, similarity } from './similar';
import { factText } from './template';
import type {
	Book,
	Chapter,
	Entity,
	EntitySubtype,
	EntityType,
	Fact,
	Kind,
	NameType,
	NewFact,
	RelationshipType,
	Snapshot,
	SubjectName,
	SyncState,
	Tag,
	TypeReveal,
	ValueType
} from './types';

// How alike two facts' texts must be to flag them (0 = nothing shared, 1 = the same).
const SIMILAR_FACT = 0.5;

// How old the loaded data can get before coming back to the page reloads it.
const STALE_MS = 60_000;

// A half-filled form. Both live in the store, not in their pages, because a
// page forgets its own values when you leave it and the store doesn't.
// They're also kept on the device, so a reload doesn't lose them.
export const emptyFactDraft = () => ({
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

export type FactDraft = ReturnType<typeof emptyFactDraft>;

// A fact's fields as the inputs of save_fact and update_fact. "undefined"
// leaves an input out, so the database stores it as empty.
export const factArgs = (fact: NewFact) => ({
	p_entity_id: fact.entityId,
	p_kind_id: fact.kindId,
	p_related_entity_id: fact.relatedEntityId ?? undefined,
	p_relationship_type_id: fact.relationshipTypeId ?? undefined,
	p_body: fact.body ?? undefined,
	p_value_number: fact.valueNumber ?? undefined,
	p_value_text: fact.valueText ?? undefined,
	p_quantity: fact.quantity ?? undefined,
	p_parent_fact_id: fact.parentFactId ?? undefined,
	p_tag_ids: fact.tagIds,
	p_new_type_id: fact.newTypeId ?? undefined,
	p_new_subtype_id: fact.newSubtypeId ?? undefined,
	p_new_name: fact.newName ?? undefined,
	p_new_name_type_id: fact.newNameTypeId ?? undefined
});

// And back again, for showing a save before the database has it.
const factFields = (args: SaveArgs<'save_fact' | 'update_fact'>) => ({
	entityId: args.p_entity_id,
	kindId: args.p_kind_id,
	relatedEntityId: args.p_related_entity_id ?? null,
	relationshipTypeId: args.p_relationship_type_id ?? null,
	body: args.p_body ?? null,
	valueNumber: args.p_value_number ?? null,
	valueText: args.p_value_text ?? null,
	quantity: args.p_quantity ?? null,
	tagIds: args.p_tag_ids ?? [],
	parentFactId: args.p_parent_fact_id ?? null
});

// Whether a chapter's label is a number ("12") rather than a name ("Prologue").
export const isNumber = (label: string) => /^\d+$/.test(label.trim());

const emptySubjectDraft = () => ({
	name: '',
	typeId: '',
	subtypeId: '', // '' = no sub-type
	internalName: '',
	notes: ''
});

type Options = {
	queue: SaveQueue;
	load: () => Promise<Snapshot>;
	storage: DeviceStorage; // where drafts are kept: the browser's localStorage
	owner: string; // the signed-in account's id
};

export class EntryStore {
	books = $state<Book[]>([]);
	chapters = $state<Chapter[]>([]);
	entityTypes = $state<EntityType[]>([]);
	entitySubtypes = $state<EntitySubtype[]>([]);
	nameTypes = $state<NameType[]>([]);
	relationshipTypes = $state<RelationshipType[]>([]);
	entities = $state<Entity[]>([]);
	names = $state<SubjectName[]>([]);
	typeReveals = $state<TypeReveal[]>([]);
	kinds = $state<Kind[]>([]);
	tags = $state<Tag[]>([]);
	facts = $state<Fact[]>([]);

	// The chapter everything is logged in. Empty only while no book has any.
	chapterId = $state('');

	// How recently each subject was used: a higher number is more recent.
	// Being created or being in a saved fact (as its subject or its About)
	// makes a subject the most recent.
	private lastUsed = $state<Record<string, number>>({});
	private uses = 0;

	// Subjects added since the page loaded, marked "New".
	private newEntityIds = new Set<string>();

	queue: SaveQueue;
	private load: () => Promise<Snapshot>;
	private storage: DeviceStorage;
	private draftKey: string;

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

	constructor({ queue, load, storage, owner }: Options) {
		this.queue = queue;
		this.load = load;
		this.storage = storage;
		this.draftKey = `crawl-notes:drafts:${owner}`;
		this.queue.onmismatch = (oldId, id) => this.settleMismatch(oldId, id);
		this.restoreDrafts();
	}

	// --- Drafts on the device ---

	// The layout calls this whenever a draft changes.
	saveDrafts() {
		const drafts = JSON.stringify({
			fact: this.factDraft,
			subject: this.subjectDraft,
			chapterId: this.chapterId
		});
		try {
			this.storage.setItem(this.draftKey, drafts);
		} catch {
			// Storage full or blocked. The drafts still last until a reload.
		}
	}

	private restoreDrafts() {
		try {
			const saved = JSON.parse(this.storage.getItem(this.draftKey) ?? '{}');
			Object.assign(this.factDraft, saved.fact);
			Object.assign(this.subjectDraft, saved.subject);
			this.chapterId = saved.chapterId ?? '';
		} catch {
			// Unreadable drafts: start with empty forms.
		}
	}

	// True while either form is being filled in, so its chapter shouldn't move
	// by itself.
	private get busy() {
		return this.factInProgress || this.subjectDraft.name.trim() !== '';
	}

	// --- Loading ---

	loaded = $state(false); // true from the first successful load on
	loadError = $state(''); // why the last load failed, if it did
	private refreshing: Promise<void> | null = null;
	private refreshAgain = false;
	private refreshedAt = 0;
	// While loading: the saves the loaded data might not include yet.
	private replay: Job[] = [];

	/**
	 * Loads everything from the database, then applies unsent saves on top. If
	 * loading fails, what's on screen stays as it was and loadError says why.
	 */
	refresh(): Promise<void> {
		if (this.refreshing) this.refreshAgain = true;
		this.refreshing ??= this.refreshNow().finally(() => (this.refreshing = null));
		return this.refreshing;
	}

	private async refreshNow() {
		this.loadError = '';
		try {
			do {
				this.refreshAgain = false;
				// Saves waiting now, plus any made while loading (run() adds those).
				this.replay = [...this.queue.jobs];
				const snapshot = await this.load();
				this.fill(snapshot);
			} while (this.refreshAgain);
			this.loaded = true;
			this.refreshedAt = Date.now();
		} catch (error) {
			this.loadError = error instanceof Error ? error.message : String(error);
		}
	}

	/**
	 * Back online, or back to this page: send what's waiting, and pick up what
	 * was logged on the other device.
	 */
	comeBack() {
		void this.queue.flush();
		if (Date.now() - this.refreshedAt > STALE_MS) void this.refresh();
	}

	private fill(data: Snapshot) {
		const chapterBefore = this.chapterId;

		this.books = data.books;
		this.chapters = data.chapters;
		this.entityTypes = data.entityTypes;
		this.entitySubtypes = data.entitySubtypes;
		this.nameTypes = data.nameTypes;
		this.relationshipTypes = data.relationshipTypes;
		this.kinds = data.kinds;
		this.tags = data.tags;
		this.entities = data.entities.map((e) => ({ ...e, isNew: this.newEntityIds.has(e.id) }));
		this.names = data.names;
		this.typeReveals = data.typeReveals;
		this.facts = data.facts;
		this.lastUsed = {};
		for (const id of data.useOrder) this.markUsed(id);
		this.chapterId = data.currentChapterId ?? '';

		for (const job of this.replay) this.apply(job);

		// Use the chapter saved with the account, except under a half-filled
		// form: that stays in the chapter it was started in.
		const exists = (id: string) => this.chapters.some((c) => c.id === id);
		if (this.busy && exists(chapterBefore)) this.chapterId = chapterBefore;
		if (!exists(this.chapterId)) this.chapterId = this.orderedChapters[0]?.id ?? '';

		this.tidyDraft();
	}

	// Clears anything in the fact draft that no longer exists.
	protected tidyDraft() {
		const draft = this.factDraft;
		if (!this.facts.some((f) => f.id === draft.leadId)) draft.leadId = null;
		if (!this.entity(draft.subjectId)) draft.subjectId = null;
		if (!this.entity(draft.aboutId)) draft.aboutId = null;
		if (!this.kind(draft.kindId)) draft.kindId = null;
		draft.tagIds = draft.tagIds.filter((id) => this.tags.some((t) => t.id === id));
	}

	// --- Saving ---

	protected run<F extends SaveName>(fn: F, args: SaveArgs<F>) {
		const job = this.queue.add(fn, args);
		this.replay.push(job);
		this.apply(job);
	}

	// Makes a save show on screen. Also used to put unsent saves back after a
	// reload, so each case does nothing when its row is already there.
	private apply(job: Job) {
		const has = (list: { id: string }[], id: string) => list.some((item) => item.id === id);

		switch (job.fn) {
			case 'set_current_chapter':
				this.chapterId = job.args.p_id;
				break;

			case 'add_chapter': {
				const { p_id: id, p_book_id: bookId, p_label: label } = job.args;
				if (has(this.chapters, id)) break;
				const last = this.chaptersOf(bookId).at(-1);
				this.chapters.push({ id, bookId, sortOrder: (last?.sortOrder ?? 0) + 1, label });
				break;
			}

			case 'insert_chapter': {
				const { p_id: id, p_book_id: bookId, p_label: label, p_after_id: afterId = '' } = job.args;
				if (has(this.chapters, id)) break;
				if (job.args.p_renumber) this.relabel(this.renumbering(bookId, null, label, afterId));
				const chapter = { id, bookId, sortOrder: 0, label };
				const order = this.withChapterAfter(chapter, afterId);
				this.chapters.push(chapter);
				this.reorder(order);
				break;
			}

			case 'update_chapter': {
				const { p_id: id, p_label: label, p_after_id: afterId = '' } = job.args;
				const chapter = this.chapters.find((c) => c.id === id);
				if (!chapter) break;
				if (job.args.p_renumber) {
					this.relabel(this.renumbering(chapter.bookId, id, label, afterId));
				}
				chapter.label = label;
				this.reorder(this.withChapterAfter(chapter, afterId));
				// Subjects named or typed in it may have a different newest name or type.
				const moved = [...this.names, ...this.typeReveals].filter((r) => r.chapterId === id);
				for (const entityId of new Set(moved.map((r) => r.entityId))) this.refreshSubject(entityId);
				break;
			}

			case 'set_book_released': {
				const book = this.books.find((b) => b.id === job.args.p_id);
				if (book) book.isReleased = job.args.p_is_released;
				break;
			}

			case 'remove_chapter':
				this.chapters = this.chapters.filter((c) => c.id !== job.args.p_id);
				break;

			case 'add_entity_type': {
				const { p_id: id, p_name: name } = job.args;
				if (!has(this.entityTypes, id)) {
					this.entityTypes.push({ id, name, comesInMultiples: false });
				}
				break;
			}

			case 'add_entity_subtype': {
				const { p_id: id, p_entity_type_id: typeId, p_name: name } = job.args;
				if (!has(this.entitySubtypes, id)) this.entitySubtypes.push({ id, typeId, name });
				break;
			}

			case 'add_name_type': {
				const { p_id: id, p_name: name } = job.args;
				if (!has(this.nameTypes, id)) this.nameTypes.push({ id, name, isMainName: false });
				break;
			}

			case 'add_tag': {
				const { p_id: id, p_name: name } = job.args;
				if (!has(this.tags, id)) this.tags.push({ id, name, uses: 0 });
				break;
			}

			case 'add_kind': {
				const args = job.args;
				if (has(this.kinds, args.p_id)) break;
				this.kinds.push({
					id: args.p_id,
					name: args.p_name,
					description: '',
					valueType: args.p_value_type as ValueType,
					valueRequired: false,
					needsRelatedEntity: args.p_needs_related_entity,
					needsRelationshipType: false,
					changesEntityType: false,
					addsName: false,
					hasQuantity: false,
					textTemplate: null,
					subjectTypeIds: [args.p_entity_type_id],
					aboutTypeIds: []
				});
				break;
			}

			case 'set_kind_for_type': {
				const { p_id, p_entity_type_id: typeId, p_on } = job.args;
				const kind = this.kind(p_id);
				if (!kind) break;
				const allTypes = this.entityTypes.map((t) => t.id);
				const current = kind.subjectTypeIds.length ? kind.subjectTypeIds : allTypes;
				const next = p_on
					? [...new Set([...current, typeId])]
					: current.filter((id) => id !== typeId);
				// Back to every type: kept as "no types listed".
				kind.subjectTypeIds = next.length === allTypes.length ? [] : next;
				break;
			}

			case 'save_entity': {
				const args = job.args;
				if (has(this.entities, args.p_id)) break;
				this.newEntityIds.add(args.p_id);
				this.entities.push({
					id: args.p_id,
					name: args.p_name,
					typeId: args.p_entity_type_id,
					subtypeId: args.p_entity_subtype_id ?? null,
					typeChapterId: args.p_chapter_id,
					isNew: true,
					firstChapterId: args.p_chapter_id,
					internalName: args.p_internal_name,
					notes: args.p_notes
				});
				this.names.push({
					id: args.p_id, // the database uses the subject's ID for its first name too
					entityId: args.p_id,
					name: args.p_name,
					nameTypeId: this.nameTypes.find((t) => t.isMainName)?.id ?? '',
					chapterId: args.p_chapter_id,
					isDisplay: true,
					factId: null
				});
				this.typeReveals.push({
					entityId: args.p_id,
					typeId: args.p_entity_type_id,
					subtypeId: args.p_entity_subtype_id ?? null,
					chapterId: args.p_chapter_id,
					factId: null
				});
				this.markUsed(args.p_id);
				break;
			}

			case 'save_fact': {
				const args = job.args;
				if (has(this.facts, args.p_id)) break;
				const fact: Fact = {
					id: args.p_id,
					chapterId: args.p_chapter_id,
					sequence: this.nextSequence(args.p_chapter_id),
					...factFields(args),
					supersedesFactId: null
				};
				this.facts.push(fact);
				// The subject goes last, so it ends up ahead of the About.
				if (fact.relatedEntityId) this.markUsed(fact.relatedEntityId);
				this.markUsed(fact.entityId);
				this.countTags(fact.tagIds, 1);
				this.recordName(fact, args.p_new_name, args.p_new_name_type_id);
				this.recordType(fact, args.p_new_type_id, args.p_new_subtype_id);
				this.refreshSubject(fact.entityId);
				break;
			}

			case 'update_fact': {
				const args = job.args;
				const fact = this.fact(args.p_id);
				if (!fact) break;
				const subjectBefore = fact.entityId;
				// In another chapter it goes to the end, and its group follows.
				if (args.p_chapter_id !== fact.chapterId) {
					for (const moved of [fact, ...this.groupOf(fact.id)]) {
						moved.sequence = this.nextSequence(args.p_chapter_id);
						moved.chapterId = args.p_chapter_id;
					}
				}
				this.countTags(fact.tagIds, -1);
				Object.assign(fact, factFields(args), {
					supersedesFactId: args.p_supersedes_fact_id ?? null
				});
				this.countTags(fact.tagIds, 1);
				this.recordName(fact, args.p_new_name, args.p_new_name_type_id);
				this.recordType(fact, args.p_new_type_id, args.p_new_subtype_id);
				this.refreshSubject(subjectBefore);
				this.refreshSubject(fact.entityId);
				break;
			}

			case 'delete_fact': {
				const fact = this.fact(job.args.p_id);
				if (!fact) break;
				this.recordName(fact, undefined, undefined);
				this.recordType(fact, undefined, undefined);
				this.countTags(fact.tagIds, -1);
				this.facts = this.facts.filter((f) => f.id !== fact.id);
				this.refreshSubject(fact.entityId);
				break;
			}

			case 'update_entity': {
				const args = job.args;
				const entity = this.entity(args.p_id);
				if (!entity) break;
				entity.internalName = args.p_internal_name;
				entity.notes = args.p_notes;
				for (const n of this.namesOf(entity.id)) {
					n.isDisplay = n.id === args.p_display_name_id;
					if (n.id === args.p_name_id) {
						Object.assign(n, { name: args.p_name, chapterId: args.p_chapter_id });
					}
				}
				const firstType = this.typesOf(entity.id).find((t) => !t.factId);
				if (args.p_entity_type_id && firstType) {
					Object.assign(firstType, {
						typeId: args.p_entity_type_id,
						subtypeId: args.p_entity_subtype_id ?? null,
						chapterId: args.p_chapter_id
					});
				}
				this.refreshSubject(entity.id);
				break;
			}

			case 'delete_entity': {
				const id = job.args.p_id;
				this.entities = this.entities.filter((e) => e.id !== id);
				this.names = this.names.filter((n) => n.entityId !== id);
				this.typeReveals = this.typeReveals.filter((t) => t.entityId !== id);
				break;
			}
		}
	}

	// --- Parts of apply(): the same steps the database functions take ---

	// Gives chapters their places from the order they're listed in.
	private reorder(order: Chapter[]) {
		const places = new Map(order.map((c, i) => [c.id, i]));
		for (const c of this.chapters) c.sortOrder = places.get(c.id) ?? c.sortOrder;
	}

	// Gives chapters their new numbers.
	private relabel(changes: { id: string; to: string }[] | null) {
		const labels = new Map(changes?.map((c) => [c.id, c.to]));
		for (const c of this.chapters) c.label = labels.get(c.id) ?? c.label;
	}

	// The place after a chapter's last fact.
	private nextSequence(chapterId: string) {
		const inChapter = this.facts.filter((f) => f.chapterId === chapterId);
		return Math.max(0, ...inChapter.map((f) => f.sequence)) + 1;
	}

	private countTags(tagIds: string[], by: number) {
		for (const tag of this.tags) if (tagIds.includes(tag.id)) tag.uses += by;
	}

	// The name a "New name" fact records follows the fact: added, corrected,
	// moved, or (with no name) removed.
	private recordName(fact: Fact, name?: string, nameTypeId?: string) {
		const current = this.names.find((n) => n.factId === fact.id);
		if (!name) {
			if (current) this.names = this.names.filter((n) => n !== current);
			return;
		}
		const isDisplay = !!current?.isDisplay && current.entityId === fact.entityId;
		const values = { entityId: fact.entityId, name, nameTypeId: nameTypeId ?? '', isDisplay };
		if (current) Object.assign(current, values, { chapterId: fact.chapterId });
		else this.names.push({ id: fact.id, factId: fact.id, chapterId: fact.chapterId, ...values });
	}

	// The same for the type a "Subject type change" fact records. A subject has
	// one type per chapter, so the fact's takes the place of any other there.
	private recordType(fact: Fact, typeId?: string, subtypeId?: string) {
		const here = (t: TypeReveal) => t.entityId === fact.entityId && t.chapterId === fact.chapterId;
		const current = this.typeReveals.find((t) => t.factId === fact.id);
		if (current && !(typeId && here(current))) {
			if (this.isOnlyFirstType(current)) current.factId = null;
			else this.typeReveals = this.typeReveals.filter((t) => t !== current);
		}
		if (!typeId) return;
		const values = { typeId, subtypeId: subtypeId ?? null, factId: fact.id };
		const there = this.typeReveals.find(here);
		if (there) Object.assign(there, values);
		else {
			this.typeReveals.push({ entityId: fact.entityId, chapterId: fact.chapterId, ...values });
		}
	}

	// Whether a type change took the place of its subject's first type. That
	// type stays when its fact goes, so a subject is never left without one.
	protected isOnlyFirstType(type: TypeReveal) {
		return !this.typesOf(type.entityId).some(
			(t) => t !== type && (!t.factId || this.inStoryOrder(t, type) < 0)
		);
	}

	// Works out what the lists show for a subject from its names and types.
	protected refreshSubject(id: string) {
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

	// The database kept something other than what was sent: the other device had
	// already added it (then `id` is that one), or it couldn't be undone (then
	// `id` is empty). Switch to what's really there, then reload to match.
	protected settleMismatch(oldId: string, id: string | null) {
		if (id) {
			Object.assign(this.factDraft, swapId(this.factDraft, oldId, id));
			Object.assign(this.subjectDraft, swapId(this.subjectDraft, oldId, id));
			if (this.chapterId === oldId) this.chapterId = id;
			// Rename it here too, so the forms keep working until the reload is in.
			for (const list of [
				this.chapters,
				this.entityTypes,
				this.entitySubtypes,
				this.nameTypes,
				this.kinds,
				this.tags
			]) {
				const item = list.find((i) => i.id === oldId);
				if (item && !list.some((i) => i.id === id)) item.id = id;
			}
		}
		void this.refresh();
	}

	/** Drops a save the database refused. Asked for by Justin, never automatic. */
	discard(job: Job) {
		this.queue.remove(job.key);
		void this.refresh();
	}

	// Saves the database refused, with the reason in `problem`.
	get refusedJobs() {
		return this.queue.jobs.filter((job) => job.problem);
	}

	// How many saves haven't reached the database. The current chapter is only
	// a bookmark, so it isn't counted.
	get unsyncedCount() {
		return this.queue.jobs.filter((job) => job.fn !== 'set_current_chapter').length;
	}

	// Whether the database refused to add a fact or subject at all. There's
	// nothing there to edit until it's retried or discarded.
	neverSaved(id: string) {
		return this.refusedJobs.some(
			(job) => (job.fn === 'save_fact' || job.fn === 'save_entity') && job.args.p_id === id
		);
	}

	// Where a fact is on its way to the database.
	syncState(id: string): SyncState {
		const job = this.queue.jobs.find((j) => j.args.p_id === id);
		if (!job) return 'saved';
		if (job.problem) return 'refused';
		return this.queue.waiting ? 'unsynced' : 'saving';
	}

	// What a save is, in words, for the "couldn't be saved" notice.
	describe(job: Job): string {
		switch (job.fn) {
			case 'save_fact': {
				const fact = this.facts.find((f) => f.id === job.args.p_id);
				const name = this.entity(job.args.p_entity_id)?.name ?? 'an unknown subject';
				return `Fact about ${name}: ${(fact && this.factSentence(fact)) || job.args.p_body || ''}`;
			}
			case 'save_entity':
				return `Subject: ${job.args.p_name}`;
			case 'update_fact':
				return `Edited fact about ${this.entity(job.args.p_entity_id)?.name ?? 'an unknown subject'}: ${job.args.p_body ?? this.kind(job.args.p_kind_id)?.name ?? ''}`;
			case 'update_entity':
				return `Edited subject: ${job.args.p_name}`;
			case 'delete_fact':
				return 'Deleting a fact';
			case 'delete_entity':
				return 'Deleting a subject';
			case 'add_chapter':
				return `Chapter: ${job.args.p_label}`;
			case 'add_entity_type':
				return `Type: ${job.args.p_name}`;
			case 'add_entity_subtype':
				return `Sub-type: ${job.args.p_name}`;
			case 'add_name_type':
				return `Name type: ${job.args.p_name}`;
			case 'add_tag':
				return `Tag: ${job.args.p_name}`;
			case 'add_kind':
				return `Kind: ${job.args.p_name}`;
			case 'set_kind_for_type':
				return `Kind list for ${this.typeName(job.args.p_entity_type_id)}`;
			case 'insert_chapter':
				return `Chapter: ${job.args.p_label}`;
			case 'update_chapter':
				return `Edited chapter: ${job.args.p_label}`;
			case 'set_book_released': {
				const label = this.books.find((b) => b.id === job.args.p_id)?.label ?? 'a book';
				return `${job.args.p_is_released ? 'Releasing' : 'Unreleasing'} ${label}`;
			}
			case 'remove_chapter':
				return 'Removing a chapter';
			case 'set_current_chapter':
				return 'Current chapter';
		}
	}

	// --- Subjects by recent use ---

	private markUsed(id: string) {
		this.lastUsed[id] = ++this.uses;
	}

	// All subjects, most recently used first. The pickers list them this way.
	get recentEntities() {
		return [...this.entities].sort(
			(a, b) => (this.lastUsed[b.id] ?? 0) - (this.lastUsed[a.id] ?? 0)
		);
	}

	// --- Books and chapters ---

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

	// A chapter's place in the whole story, or -1 if it's unknown.
	position(chapterId: string | undefined) {
		const chapter = this.chapters.find((c) => c.id === chapterId);
		if (!chapter) return -1;
		return this.books.findIndex((b) => b.id === chapter.bookId) * 1000 + chapter.sortOrder;
	}

	// Moves to a chapter. Saved with the account, so every device follows.
	setChapter(id: string) {
		this.run('set_current_chapter', { p_id: id });
	}

	// "Chapter 5" for a numbered chapter, the label itself otherwise ("Prologue").
	chapterLabel(id: string) {
		const { label } = this.chapters.find((c) => c.id === id)!;
		return isNumber(label) ? `Chapter ${label}` : label;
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
			.filter(isNumber)
			.map(Number);
		return String(Math.max(0, ...numbers) + 1);
	}

	// A book's chapters with one of them (or a new one) put after another.
	protected withChapterAfter(chapter: Chapter, afterId: string) {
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
			!this.entities.some((e) => e.firstChapterId === id)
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
	// The database checks too: if the other device has used the chapter by now,
	// it stays, and shows up again here.
	removeChapter(id: string) {
		const chapter = this.chapters.find((c) => c.id === id);
		if (!chapter || this.removableChapter(chapter.bookId)?.id !== id) return;
		if (this.chapterId === id) {
			const ordered = this.orderedChapters;
			const i = ordered.findIndex((c) => c.id === id);
			this.setChapter((ordered[i - 1] ?? ordered[i + 1]).id);
		}
		this.run('remove_chapter', { p_id: id });
	}

	// Adds a chapter at the end of a book, for logging while reading.
	// The Books screen can also put one earlier in a book (insertChapter).
	addChapter(bookId: string, label: string) {
		const id = newId();
		this.run('add_chapter', { p_id: id, p_book_id: bookId, p_label: label.trim() });
		return this.chapters.find((c) => c.id === id)!;
	}

	// --- A subject's names and types, and a fact's group ---

	protected inStoryOrder = (a: { chapterId: string }, b: { chapterId: string }) =>
		this.position(a.chapterId) - this.position(b.chapterId);

	/** A subject's names, oldest first. */
	namesOf(entityId: string) {
		return this.names.filter((n) => n.entityId === entityId).sort(this.inStoryOrder);
	}

	/** A subject's types, oldest first. */
	typesOf(entityId: string) {
		return this.typeReveals.filter((t) => t.entityId === entityId).sort(this.inStoryOrder);
	}

	fact(id: string | null) {
		return this.facts.find((f) => f.id === id) ?? null;
	}

	/** The facts grouped under a lead fact. */
	groupOf(factId: string) {
		return this.facts
			.filter((f) => f.parentFactId === factId)
			.sort((a, b) => a.sequence - b.sequence);
	}

	// --- Types, sub-types, and name types ---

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
		const id = newId();
		this.run('add_entity_type', { p_id: id, p_name: name.trim() });
		return this.entityTypes.find((t) => t.id === id)!;
	}

	// Adds a name type (the fact form's "+ New name type"). Not a main name,
	// so names of a new type show under "also known as" for readers.
	addNameType(name: string) {
		const id = newId();
		this.run('add_name_type', { p_id: id, p_name: name.trim() });
		return this.nameTypes.find((t) => t.id === id)!;
	}

	// Adds a sub-type to a type (the New subject screen's "+ New sub-type").
	addSubtype(typeId: string, name: string) {
		const id = newId();
		this.run('add_entity_subtype', { p_id: id, p_entity_type_id: typeId, p_name: name.trim() });
		return this.entitySubtypes.find((s) => s.id === id)!;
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

	// The last value logged before a point in the story, for the same subject,
	// Kind and About entity. The point is the end of the current chapter (where
	// a new fact would go), or a saved fact's own place. This matches how the
	// database picks "raises to" or "lowers to" (the fact_texts view).
	previousValue(
		entityId: string,
		kindId: string,
		aboutId: string | null,
		before: { chapterId: string; sequence: number } = {
			chapterId: this.chapterId,
			sequence: Infinity
		}
	) {
		const here = this.position(before.chapterId);
		const isEarlier = (f: Fact) => {
			const there = this.position(f.chapterId);
			return there < here || (there === here && f.sequence < before.sequence);
		};
		const last = this.facts
			.filter(
				(f) =>
					f.valueNumber !== null &&
					f.entityId === entityId &&
					f.kindId === kindId &&
					f.relatedEntityId === aboutId &&
					isEarlier(f)
			)
			.sort(
				(a, b) => this.position(a.chapterId) - this.position(b.chapterId) || a.sequence - b.sequence
			)
			.at(-1);
		return last ? { value: last.valueNumber!, chapterId: last.chapterId } : null;
	}

	// A saved fact's sentence: the typed text, or its Kind's template filled in.
	factSentence(fact: Fact) {
		const previous =
			fact.valueNumber !== null
				? this.previousValue(fact.entityId, fact.kindId, fact.relatedEntityId, fact)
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

	// An earlier fact this one may repeat, or null. Same subject, and either
	// their typed texts are close, or neither has any and every detail matches
	// within one chapter.
	similarFact(fact: Fact): Fact | null {
		const isEarlier = (f: Fact) => {
			const difference = this.position(f.chapterId) - this.position(fact.chapterId);
			return difference < 0 || (difference === 0 && f.sequence < fact.sequence);
		};
		return (
			this.facts.find((f) => {
				if (f.entityId !== fact.entityId || !isEarlier(f)) return false;
				if (f.body && fact.body) return similarity(f.body, fact.body) >= SIMILAR_FACT;
				return (
					!f.body &&
					!fact.body &&
					f.chapterId === fact.chapterId &&
					f.kindId === fact.kindId &&
					f.relatedEntityId === fact.relatedEntityId &&
					f.relationshipTypeId === fact.relationshipTypeId &&
					f.valueNumber === fact.valueNumber &&
					f.valueText === fact.valueText
				);
			}) ?? null
		);
	}

	// A new entity is revealed in the current chapter, from either screen.
	addEntity(
		name: string,
		typeId: string,
		subtypeId: string | null = null,
		details: { internalName?: string; notes?: string } = {}
	): Entity {
		const id = newId();
		this.run('save_entity', {
			p_id: id,
			p_name: name.trim(),
			p_entity_type_id: typeId,
			p_chapter_id: this.chapterId,
			// "undefined" leaves an input out, so the database stores it as empty.
			p_entity_subtype_id: subtypeId ?? undefined,
			p_internal_name: details.internalName?.trim() || undefined,
			p_notes: details.notes?.trim() || undefined
		});
		return this.entity(id)!;
	}

	// Whether a Kind is offered for subjects of a type. No types listed means every type.
	kindFits(kind: Kind, typeId: string) {
		return kind.subjectTypeIds.length === 0 || kind.subjectTypeIds.includes(typeId);
	}

	// Whether a type is the only one a Kind is offered for. That one can't be
	// turned off: with no types listed, the Kind would be offered everywhere.
	isOnlyType(kind: Kind, typeId: string) {
		return kind.subjectTypeIds.length === 1 && kind.subjectTypeIds[0] === typeId;
	}

	// Turns a Kind on or off for one subject type ("Edit list" in the Kind picker).
	setKindForType(kindId: string, typeId: string, on: boolean) {
		const kind = this.kind(kindId);
		if (!kind || (!on && this.isOnlyType(kind, typeId))) return;
		this.run('set_kind_for_type', { p_id: kindId, p_entity_type_id: typeId, p_on: on });
	}

	addKind(
		name: string,
		valueType: ValueType,
		needsRelatedEntity: boolean,
		subjectTypeId: string
	): Kind {
		const id = newId();
		this.run('add_kind', {
			p_id: id,
			p_name: name.trim(),
			p_value_type: valueType,
			p_needs_related_entity: needsRelatedEntity,
			p_entity_type_id: subjectTypeId
		});
		return this.kind(id)!;
	}

	findTag(name: string) {
		return this.tags.find((t) => normalizeName(t.name) === normalizeName(name)) ?? null;
	}

	addTag(name: string): Tag {
		const id = newId();
		this.run('add_tag', { p_id: id, p_name: name.trim() });
		return this.tags.find((t) => t.id === id)!;
	}

	// --- Facts ---

	// Goes at the end of the current chapter, or of its lead's if it's grouped.
	saveFact(input: NewFact) {
		const lead = this.facts.find((f) => f.id === input.parentFactId);
		this.run('save_fact', {
			p_id: newId(),
			p_chapter_id: lead?.chapterId ?? this.chapterId,
			...factArgs(input)
		});
	}
}

// All the authoring screens share one store, handed down by their layout.
const KEY = Symbol('entry-store');
export const setEntryStore = (store: EntryStore) => setContext(KEY, store);
export const getEntryStore = () => getContext<EntryStore>(KEY);
