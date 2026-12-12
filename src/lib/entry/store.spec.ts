import { describe, expect, it } from 'vitest';
import { snapshot } from './fixtures';
import { SaveQueue, type DeviceStorage, type Job, type Outcome } from './queue.svelte';
import { EntryStore } from './store.svelte';
import type { NewFact, Snapshot } from './types';

// A stand-in for the browser's localStorage.
function fakeStorage(): DeviceStorage {
	const items = new Map<string, string>();
	return {
		get length() {
			return items.size;
		},
		key: (i) => [...items.keys()][i] ?? null,
		getItem: (key) => items.get(key) ?? null,
		setItem: (key, value) => void items.set(key, value),
		removeItem: (key) => void items.delete(key)
	};
}

const saved = (job: Job): Outcome => ({ status: 'saved', id: job.args.p_id });
const offline = (): Outcome => ({ status: 'offline' });

type Setup = {
	answer?: (job: Job) => Outcome;
	storage?: DeviceStorage;
	load?: () => Promise<Snapshot>;
};

/** A store loaded with the placeholder data. Its "database" answers with `answer`. */
async function open({ answer = saved, storage = fakeStorage(), load }: Setup = {}) {
	const store = new EntryStore({
		queue: new SaveQueue(async (job) => answer(job), storage, 'test-user'),
		load: load ?? (async () => snapshot()),
		storage,
		owner: 'test-user'
	});
	await store.refresh();
	return store;
}

const newFact = (more: Partial<NewFact> = {}): NewFact => ({
	entityId: 'e1',
	kindId: 'k-Description',
	relatedEntityId: null,
	relationshipTypeId: null,
	newTypeId: null,
	newSubtypeId: null,
	newName: null,
	newNameTypeId: null,
	body: '[Placeholder fact]',
	valueNumber: null,
	valueText: null,
	quantity: null,
	tagIds: [],
	parentFactId: null,
	...more
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// Half-filled forms live in the store so switching screens doesn't lose them.
describe('fact draft', () => {
	it('keeps the subject and the lead after a save, and clears the rest', async () => {
		const store = await open();
		Object.assign(store.factDraft, {
			leadId: 'f1',
			subjectId: 'e1',
			kindId: 'k-Level',
			aboutId: 'e3',
			valueInput: '3',
			body: 'Test text',
			tagIds: ['g1']
		});
		store.clearFactDraft();
		expect(store.factDraft).toEqual({
			...(await open()).factDraft,
			leadId: 'f1',
			subjectId: 'e1'
		});
	});

	it('counts as a fact under way once a Kind is picked', async () => {
		const store = await open();
		store.factDraft.subjectId = 'e1';
		expect(store.factInProgress).toBe(false);
		store.factDraft.kindId = 'k-Level';
		expect(store.factInProgress).toBe(true);
	});

	it('changes only the subject when logging a fact about another one', async () => {
		const store = await open();
		Object.assign(store.factDraft, { subjectId: 'e1', aboutId: 'e3', body: 'Test text' });
		store.startFactAbout('e2');
		expect(store.factDraft).toMatchObject({ subjectId: 'e2', aboutId: 'e3', body: 'Test text' });
	});

	it('never leaves a fact pointing at its own subject', async () => {
		const store = await open();
		Object.assign(store.factDraft, { subjectId: 'e1', aboutId: 'e3' });
		store.startFactAbout('e3');
		expect(store.factDraft.aboutId).toBeNull();
	});

	it('survives a reload, in the chapter it was started in', async () => {
		const storage = fakeStorage();
		const before = await open({ storage });
		before.setChapter('b1-c2');
		Object.assign(before.factDraft, { subjectId: 'e1', kindId: 'k-Trait', body: 'Test text' });
		before.subjectDraft.name = '[Half a name]';
		before.saveDrafts();

		// The other device has moved on to chapter 4 by now.
		const after = await open({ storage });
		expect(after.factDraft).toMatchObject({ subjectId: 'e1', body: 'Test text' });
		expect(after.subjectDraft.name).toBe('[Half a name]');
		expect(after.chapterId).toBe('b1-c2');
	});

	it('drops what no longer exists after a reload', async () => {
		const storage = fakeStorage();
		const before = await open({ storage });
		Object.assign(before.factDraft, {
			leadId: 'gone',
			subjectId: 'e1',
			aboutId: 'gone',
			tagIds: ['gone', 'g1']
		});
		before.saveDrafts();
		const after = await open({ storage });
		expect(after.factDraft).toMatchObject({
			leadId: null,
			subjectId: 'e1',
			aboutId: null,
			tagIds: ['g1']
		});
	});
});

// The pickers list subjects in this order, and only show the first few.
describe('recent subjects', () => {
	const ids = (store: EntryStore) => store.recentEntities.map((e) => e.id);

	it('starts in the order the data was used', async () => {
		expect(ids(await open())).toEqual([...snapshot().useOrder].reverse());
	});

	it('puts a new subject first', async () => {
		const store = await open();
		const { id } = store.addEntity('[Item C]', store.entityTypes[0].id);
		expect(ids(store)[0]).toBe(id);
	});

	it("puts a saved fact's subject first, then its About, and keeps every subject once", async () => {
		const store = await open();
		store.saveFact(newFact({ entityId: 'e7', relatedEntityId: 'e3' }));
		expect(ids(store).slice(0, 2)).toEqual(['e7', 'e3']);
		expect([...ids(store)].sort()).toEqual(store.entities.map((e) => e.id).sort());
	});
});

// Both switches have to be on: the Kind's, and the type's of what's counted.
describe('quantity', async () => {
	const store = await open();
	const takes = (kindId: string, subjectId: string, aboutId: string | null = null) =>
		store.takesQuantity(store.kind(kindId), store.entity(subjectId), store.entity(aboutId));

	it('goes by the About entity when the Kind has one', () => {
		expect(takes('k-Item gained', 'e1', 'e5')).toBe(true); // an item
		expect(takes('k-Item gained', 'e1', 'e11')).toBe(true); // a loot box
		expect(takes('k-Item gained', 'e1')).toBe(true); // not picked yet
		expect(takes('k-Stat', 'e1', 'e7')).toBe(false);
	});

	it('goes by the subject when the Kind has no About', () => {
		expect(takes('k-Appears', 'e3')).toBe(true); // a mob
		expect(takes('k-Appears', 'e1')).toBe(false); // a character
		expect(takes('k-Status change', 'e3')).toBe(true);
		expect(takes('k-Status change', 'e1')).toBe(false);
		expect(takes('k-Description', 'e3')).toBe(false);
	});
});

describe('saving', () => {
	it('shows a fact right away and marks it until the database has it', async () => {
		const store = await open();
		store.saveFact(newFact());
		const fact = store.facts.at(-1)!;
		expect(fact).toMatchObject({ chapterId: 'b1-c4', sequence: 6, body: '[Placeholder fact]' });
		expect(store.syncState(fact.id)).toBe('saving');
		expect(store.unsyncedCount).toBe(1);
		await settle();
		expect(store.syncState(fact.id)).toBe('saved');
		expect(store.unsyncedCount).toBe(0);
	});

	it('puts unsent saves back after a reload, in order', async () => {
		const storage = fakeStorage();
		const before = await open({ storage, answer: offline });
		const chapter = before.addChapter('b1', '13');
		before.setChapter(chapter.id);
		const subject = before.addEntity('[Item C]', 't-Item');
		before.saveFact(newFact({ entityId: subject.id }));
		await settle();

		const after = await open({ storage, answer: offline });
		expect(after.chapterId).toBe(chapter.id);
		expect(after.entity(subject.id)?.name).toBe('[Item C]');
		const fact = after.facts.at(-1)!;
		expect(fact).toMatchObject({ entityId: subject.id, chapterId: chapter.id });
		await after.queue.flush();
		expect(after.syncState(fact.id)).toBe('unsynced');
		expect(after.unsyncedCount).toBe(3); // the current chapter isn't counted
	});

	it("doesn't lose or repeat a fact saved while the data is reloading", async () => {
		let finish = (_: Snapshot) => {};
		let slow = false;
		const store = await open({
			load: () =>
				slow ? new Promise((resolve) => (finish = resolve)) : Promise.resolve(snapshot())
		});
		slow = true;
		const reload = store.refresh();
		store.saveFact(newFact());
		await settle(); // saved, but the data being loaded doesn't have it
		finish(snapshot());
		await reload;
		expect(store.facts.filter((f) => f.body === '[Placeholder fact]')).toHaveLength(1);
	});

	it('keeps what is on screen when reloading fails', async () => {
		let fail = false;
		const store = await open({
			load: async () => {
				if (fail) throw new Error('No signal');
				return snapshot();
			}
		});
		fail = true;
		await store.refresh();
		expect(store.loadError).toBe('No signal');
		expect(store.loaded).toBe(true);
		expect(store.entities).toHaveLength(snapshot().entities.length);
	});

	it('switches a half-filled form to the term the database already had', async () => {
		const store = await open({
			answer: (job) => (job.fn === 'add_tag' ? { status: 'saved', id: 'g1' } : saved(job))
		});
		store.factDraft.tagIds = [store.addTag('[Same tag]').id];
		await settle();
		expect(store.factDraft.tagIds).toEqual(['g1']);
		expect(store.tags).toHaveLength(snapshot().tags.length);
	});

	it('follows the account to another chapter, except under a half-filled form', async () => {
		let current = 'b1-c4';
		const store = await open({ load: async () => ({ ...snapshot(), currentChapterId: current }) });
		current = 'b1-c7';
		await store.refresh();
		expect(store.chapterId).toBe('b1-c7');
		store.factDraft.kindId = 'k-Trait';
		current = 'b1-c8';
		await store.refresh();
		expect(store.chapterId).toBe('b1-c7');
	});

	it('gives the subject its new type, unless a later chapter already changed it', async () => {
		const store = await open();
		store.saveFact(newFact({ kindId: 'k-Subject type change', newTypeId: 't-Boss' }));
		expect(store.entity('e1')).toMatchObject({ typeId: 't-Boss', subtypeId: null });
		store.setChapter('b1-c2');
		store.saveFact(newFact({ kindId: 'k-Subject type change', newTypeId: 't-Mob' }));
		expect(store.entity('e1')?.typeId).toBe('t-Boss');
	});
});

describe('chapters', () => {
	it('starts on the first chapter when none is saved, and on none when there are none', async () => {
		const load = async () => ({ ...snapshot(), currentChapterId: null });
		expect((await open({ load })).chapterId).toBe('b1-pro');
		const empty = await open({ load: async () => ({ ...(await load()), chapters: [] }) });
		expect(empty.chapterId).toBe('');
		empty.setChapter(empty.addChapter('b1', '1').id);
		expect(empty.chapter.label).toBe('1');
	});

	it('removes an empty last chapter and steps back', async () => {
		const store = await open();
		const added = store.addChapter('b1', '13');
		store.setChapter(added.id);
		store.removeChapter(added.id);
		expect(store.chapterId).toBe('b1-c12');
		expect(store.chapters.some((c) => c.id === added.id)).toBe(false);
	});
});

describe('sentences and duplicates', () => {
	it('compares a value with the one before it, even in the same chapter', async () => {
		const store = await open();
		const stat = (valueNumber: number) =>
			store.saveFact(newFact({ kindId: 'k-Stat', relatedEntityId: 'e7', body: null, valueNumber }));
		stat(10);
		stat(9);
		expect(store.facts.slice(-2).map((f) => store.factSentence(f))).toEqual([
			'Stat: [Stat A] raises to 10',
			'Stat: [Stat A] lowers to 9'
		]);
		expect(store.previousValue('e1', 'k-Stat', 'e7')).toEqual({ value: 9, chapterId: 'b1-c4' });
	});

	it('flags the later of two facts that look alike', async () => {
		const store = await open();
		store.saveFact(newFact({ body: 'Test Character has a [placeholder] on the left arm.' }));
		store.setChapter('b1-c5');
		store.saveFact(newFact({ body: 'Test Character has a [placeholder] on the arm.' }));
		store.saveFact(newFact({ body: 'Something else entirely, with no words in common.' }));
		const [first, second, other] = store.facts.slice(-3);
		expect(store.similarFact(second)?.id).toBe(first.id);
		expect(store.similarFact(first)).toBeNull();
		expect(store.similarFact(other)).toBeNull();
	});
});

describe('Kinds for a type', () => {
	it("can't turn off the only type a Kind is offered for", async () => {
		const store = await open();
		const kind = store.addKind('[Kind A]', 'none', false, 't-Item');
		expect(store.isOnlyType(store.kind(kind.id)!, 't-Item')).toBe(true);
		store.setKindForType(kind.id, 't-Item', false);
		expect(store.kind(kind.id)?.subjectTypeIds).toEqual(['t-Item']);
	});
});
