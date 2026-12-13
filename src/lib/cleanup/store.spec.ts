import { describe, expect, it } from 'vitest';
import { SaveQueue, type DeviceStorage, type Job, type Outcome } from '#lib/entry/queue.svelte.ts';
import type { FactEdit, Snapshot } from '#lib/entry/types.ts';
import { cleanupSnapshot } from './fixtures';
import { CleanupStore } from './store.svelte';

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
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

type Setup = {
	answer?: (job: Job) => Outcome;
	storage?: DeviceStorage;
	load?: () => Promise<Snapshot>;
};

/** A store loaded with the placeholder data. `sent` lists what reached its "database". */
async function open({ answer = saved, storage = fakeStorage(), load }: Setup = {}) {
	const sent: Job[] = [];
	const store = new CleanupStore({
		queue: new SaveQueue(
			async (job) => {
				sent.push(job);
				return answer(job);
			},
			storage,
			'test-user'
		),
		load: load ?? (async () => cleanupSnapshot()),
		storage,
		owner: 'test-user'
	});
	await store.refresh();
	return Object.assign(store, { sent });
}

/** A saved fact, in the shape updateFact() takes, with some changes. */
function edited(store: CleanupStore, id: string, changes: Partial<FactEdit> = {}): FactEdit {
	const { id: _, sequence: __, ...fields } = store.fact(id)!;
	const draft = store.draftFrom(store.fact(id)!);
	return {
		...fields,
		newTypeId: draft.newTypeId || null,
		newSubtypeId: draft.newSubtypeId || null,
		newName: draft.newName || null,
		newNameTypeId: draft.newNameTypeId || null,
		...changes
	};
}

const subjectEdit = {
	name: '[Boss A]',
	displayNameId: 'e3',
	chapterId: 'b1-c3',
	typeId: 't-Boss',
	subtypeId: null,
	internalName: '',
	notes: ''
};

describe('editing a fact', () => {
	it('sends everything the form holds', async () => {
		const store = await open();
		store.updateFact('f3', edited(store, 'f3', { body: '[Better]', supersedesFactId: 'f2' }));
		expect(store.sent).toMatchObject([
			{
				fn: 'update_fact',
				args: {
					p_id: 'f3',
					p_entity_id: 'e2',
					p_kind_id: 'k-Trait',
					p_chapter_id: 'b1-c4',
					p_body: '[Better]',
					p_supersedes_fact_id: 'f2',
					p_tag_ids: []
				}
			}
		]);
		expect(store.fact('f3')).toMatchObject({ body: '[Better]', supersedesFactId: 'f2' });
	});

	it('moves a lead fact’s group along, after what’s already in the chapter', async () => {
		const store = await open();
		store.updateFact('f4', edited(store, 'f4', { chapterId: 'b1-c6' }));
		expect(store.fact('f4')).toMatchObject({ chapterId: 'b1-c6', sequence: 3 });
		expect(store.fact('f5')).toMatchObject({ chapterId: 'b1-c6', sequence: 4 });
	});

	it('corrects the name a New name fact recorded', async () => {
		const store = await open();
		store.updateFact('x7', edited(store, 'x7', { newName: '[Nickname B]', chapterId: 'b1-c7' }));
		expect(store.namesOf('e1').map((n) => [n.name, n.chapterId])).toEqual([
			['Test Character', 'b1-c1'],
			['[Nickname B]', 'b1-c7']
		]);
	});

	it('drops the name when the fact’s Kind no longer adds one', async () => {
		const store = await open();
		const changes = { kindId: 'k-Trait', newName: null, newNameTypeId: null };
		store.updateFact('x7', edited(store, 'x7', changes));
		expect(store.namesOf('e1')).toHaveLength(1);
	});

	it('moves the type with a Subject type change fact', async () => {
		const store = await open();
		store.updateFact('x8', edited(store, 'x8', { entityId: 'e1' }));
		expect(store.entity('e1')).toMatchObject({ subtypeId: 's2', typeChapterId: 'b1-c9' });
		expect(store.entity('e2')).toMatchObject({ subtypeId: null, typeChapterId: 'b1-c2' });
	});

	it('counts the tags again', async () => {
		const store = await open();
		const uses = (id: string) => store.tags.find((t) => t.id === id)!.uses;
		const before = [uses('g1'), uses('g2')];
		store.updateFact('f1', edited(store, 'f1', { tagIds: ['g2'] }));
		expect([uses('g1'), uses('g2')]).toEqual([before[0] - 1, before[1] + 1]);
	});

	it('survives a reload while there’s no signal', async () => {
		const storage = fakeStorage();
		const before = await open({ answer: offline, storage });
		before.updateFact('f3', edited(before, 'f3', { body: '[Better]', chapterId: 'b1-c5' }));
		before.deleteFact('f2');
		const after = await open({ answer: offline, storage });
		expect(after.fact('f3')).toMatchObject({ body: '[Better]', chapterId: 'b1-c5' });
		expect(after.fact('f2')).toBeNull();
		expect(after.unsyncedCount).toBe(2);
	});

	it('replaces an earlier edit the database refused', async () => {
		const store = await open({ answer: () => ({ status: 'refused', message: 'No' }) });
		store.updateFact('f3', edited(store, 'f3', { body: '[First try]' }));
		await settle();
		expect(store.refusedJobs).toHaveLength(1);
		store.updateFact('f3', edited(store, 'f3', { body: '[Second try]' }));
		await settle();
		expect(store.refusedJobs).toMatchObject([{ args: { p_body: '[Second try]' } }]);
	});

	it('follows a tag the other device had already added', async () => {
		const store = await open({
			answer: (job) => (job.fn === 'add_tag' ? { status: 'saved', id: 'g-other' } : saved(job))
		});
		store.factEdit.id = 'f3';
		store.factEdit.draft.tagIds = [store.addTag('[Tag D]').id];
		await settle();
		expect(store.factEdit.draft.tagIds).toEqual(['g-other']);
	});
});

describe('replacing an older fact', () => {
	it('offers earlier facts about the same subject, the same Kind first', async () => {
		const store = await open();
		const place = store.fact('x10')!; // a Level, in book 2
		const ids = store.replaceable('x10', 'e1', 'k-Level', place).map((f) => f.id);
		expect(ids[0]).toBe('f-level');
		expect(ids[1]).toBe('x9'); // then the newest
		expect(ids).not.toContain('f3'); // about someone else
		expect(ids).not.toContain('x10');
	});

	it('leaves out facts that something else already replaces', async () => {
		const store = await open();
		store.updateFact('x9', edited(store, 'x9', { supersedesFactId: 'f1' }));
		const ids = (id: string) => store.replaceable(id, 'e1', null, store.fact(id)!).map((f) => f.id);
		expect(ids('x10')).not.toContain('f1');
		expect(ids('x9')).toContain('f1'); // its own pick stays offered
	});
});

describe('deleting a fact', () => {
	it('takes the type it recorded with it', async () => {
		const store = await open();
		expect(store.entity('e2')!.subtypeId).toBe('s2');
		store.deleteFact('x8');
		expect(store.entity('e2')!.subtypeId).toBeNull();
		expect(store.sent).toMatchObject([{ fn: 'delete_fact', args: { p_id: 'x8' } }]);
	});

	it('keeps the type when the subject would be left without one', async () => {
		const store = await open();
		// Moved to where the subject first appears, it replaces the first type.
		store.updateFact('x8', edited(store, 'x8', { chapterId: 'b1-c2' }));
		expect(store.typesOf('e2')).toHaveLength(1);
		expect(store.keepsType(store.fact('x8')!)).toBe(true);
		store.deleteFact('x8');
		expect(store.firstType('e2')).toMatchObject({ subtypeId: 's2', chapterId: 'b1-c2' });
	});

	it('leaves a fact alone while others depend on it', async () => {
		const store = await open();
		store.deleteFact('f4'); // a fact is grouped under it
		store.updateFact('x9', edited(store, 'x9', { supersedesFactId: 'f1' }));
		store.deleteFact('f1'); // a newer fact replaces it
		expect(store.fact('f4')).not.toBeNull();
		expect(store.fact('f1')).not.toBeNull();
	});

	it('stops the entry form from adding facts under it', async () => {
		const store = await open();
		store.factDraft.leadId = 'f3';
		store.deleteFact('f3');
		expect(store.factDraft.leadId).toBeNull();
	});
});

describe('editing a subject', () => {
	it('changes its first name, type, and chapter', async () => {
		const store = await open();
		store.updateSubject('e3', subjectEdit);
		expect(store.entity('e3')).toMatchObject({
			name: '[Boss A]',
			typeId: 't-Boss',
			firstChapterId: 'b1-c3'
		});
		expect(store.sent).toMatchObject([
			{ fn: 'update_entity', args: { p_id: 'e3', p_name_id: 'e3', p_entity_type_id: 't-Boss' } }
		]);
	});

	it('works on a subject that was only just added', async () => {
		const store = await open();
		const { id } = store.addEntity('[Boss B]', 't-Boss');
		store.updateSubject(id, { ...subjectEdit, displayNameId: id });
		expect(store.entity(id)).toMatchObject({ name: '[Boss A]', firstChapterId: 'b1-c3' });
	});

	it('shows the name picked for this tool', async () => {
		const store = await open();
		store.updateSubject('e1', {
			...subjectEdit,
			name: 'Test Character',
			chapterId: 'b1-c1',
			displayNameId: 'x7'
		});
		expect(store.entity('e1')!.name).toBe('[Nickname A]');
	});
});

describe('deleting a subject', () => {
	it('works only when no fact involves it', async () => {
		const store = await open();
		store.deleteSubject('e1'); // facts are about it
		store.deleteSubject('e7'); // only pointed at
		store.factDraft.subjectId = 'e4';
		store.deleteSubject('e4');
		expect(store.entity('e1')).not.toBeNull();
		expect(store.entity('e7')).not.toBeNull();
		expect(store.entity('e4')).toBeNull();
		expect(store.namesOf('e4')).toEqual([]);
		expect(store.factDraft.subjectId).toBeNull();
	});
});

describe('typeBefore', () => {
	it('ignores the fact’s own type change', async () => {
		const store = await open();
		expect(store.typeBefore('e2', store.fact('x8')!)).toMatchObject({ subtypeId: null });
	});
});

describe('books and chapters', () => {
	const labels = (store: CleanupStore, bookId = 'b1') =>
		store.chaptersOf(bookId).map((c) => c.label);

	it('releases a book, and takes it back', async () => {
		const store = await open();
		const released = () => store.books.find((b) => b.id === 'b2')!.isReleased;
		store.setReleased('b2', true);
		expect(released()).toBe(true);
		store.setReleased('b2', false);
		expect(released()).toBe(false);
	});

	it('inserts a chapter where it belongs, without moving any facts', async () => {
		const store = await open();
		const before = store.facts.map((f) => [f.id, store.chapterLabel(f.chapterId)]);
		store.insertChapter('b1', ' Interlude ', 'b1-c2');
		store.insertChapter('b1', '[First]', '');
		expect(labels(store).slice(0, 6)).toEqual(['[First]', 'Prologue', '1', '2', 'Interlude', '3']);
		expect(store.facts.map((f) => [f.id, store.chapterLabel(f.chapterId)])).toEqual(before);
		// The other book keeps its order.
		expect(labels(store, 'b2').slice(0, 3)).toEqual(['Prologue', '1', '2']);
	});

	it('suggests a place for a numbered chapter by its number', async () => {
		const store = await open();
		store.deleteChapter('b1-c11');
		expect(store.placeForLabel('b1', '11')).toBe('b1-c10');
		expect(store.placeForLabel('b1', '13')).toBe('b1-c12');
		expect(store.placeForLabel('b1', 'Epilogue')).toBe('b1-c12');
		store.deleteChapter('b2-pro');
		expect(store.placeForLabel('b2', '0')).toBe('');
	});

	it('renames and moves a chapter in one go', async () => {
		const store = await open();
		store.updateChapter('b1-pro', 'Interlude', 'b1-c3');
		expect(labels(store).slice(0, 5)).toEqual(['1', '2', '3', 'Interlude', '4']);
	});

	it('inserts a skipped chapter and renumbers the rest, leaving facts where they are', async () => {
		const store = await open();
		const place = store.placeForLabel('b1', '9');
		expect(place).toBe('b1-c8');
		expect(store.renumbering('b1', null, '9', place)?.map((c) => `${c.from}>${c.to}`)).toEqual([
			'9>10',
			'10>11',
			'11>12',
			'12>13'
		]);
		store.insertChapter('b1', '9', place, true);
		expect(labels(store).slice(8)).toEqual(['8', '9', '10', '11', '12', '13']);
		// What was logged in Chapter 9 is still in the same chapter, now Chapter 10.
		expect(store.chapterLabel(store.fact('x8')!.chapterId)).toBe('Chapter 10');
		expect(labels(store, 'b2').at(-1)).toBe('12');
	});

	it('shifts later numbers by as much as a renamed chapter, skipping named ones', async () => {
		const store = await open();
		store.insertChapter('b1', 'Interlude', 'b1-c11');
		store.updateChapter('b1-c10', '11', 'b1-c9', true);
		expect(labels(store).slice(9)).toEqual(['9', '11', '12', 'Interlude', '13']);
		store.updateChapter('b1-c10', '10', 'b1-c9', true);
		expect(labels(store).slice(9)).toEqual(['9', '10', '11', 'Interlude', '12']);
	});

	it('offers no renumbering when it would not help', async () => {
		const store = await open();
		// A free number, a name, an unchanged number, and the last chapter.
		expect(store.renumbering('b1', null, '13', 'b1-c12')).toBeNull();
		expect(store.renumbering('b1', null, 'Interlude', 'b1-c3')).toBeNull();
		expect(store.renumbering('b1', 'b1-c5', '5', 'b1-c7')).toBeNull();
		expect(store.renumbering('b1', 'b1-c12', '13', 'b1-c11')).toBeNull();
		// Two chapters would end up with the same number.
		expect(store.renumbering('b1', null, '5', 'b1-c8')).toBeNull();
		expect(store.renumbering('b1', 'b1-c9', '3', 'b1-c8')).toBeNull();
	});

	it('keeps changes made without a signal, through a reload, and sends them in order', async () => {
		const storage = fakeStorage();
		const before = await open({ answer: offline, storage });
		const id = before.insertChapter('b1', '9', 'b1-c8', true);
		before.updateChapter(id, 'Interlude', 'b1-c3');
		before.setReleased('b2', true);

		const after = await open({ storage });
		expect(labels(after).slice(3, 6)).toEqual(['3', 'Interlude', '4']);
		expect(labels(after).at(-1)).toBe('13');
		expect(after.books.find((b) => b.id === 'b2')!.isReleased).toBe(true);
		await after.queue.flush();
		const changes = after.sent.filter((job) => job.fn !== 'set_current_chapter');
		expect(changes.map((job) => job.fn)).toEqual([
			'insert_chapter',
			'update_chapter',
			'set_book_released'
		]);
		expect(changes[0].args).toMatchObject({ p_after_id: 'b1-c8', p_renumber: true });
	});

	it('updates what a subject is now when the chapter that changed it moves', async () => {
		const store = await open();
		const type = () => store.entity('e2')!.typeChapterId;
		expect(type()).toBe('b1-c9');
		// Put before the chapter the subject first appears in, so that one is newest.
		const first = store.firstType('e2')!.chapterId;
		const place = store.chaptersOf('b1').findIndex((c) => c.id === first);
		store.updateChapter('b1-c9', '9', store.chaptersOf('b1')[place - 1]?.id ?? '');
		expect(type()).toBe(first);
	});

	it('says which facts a move would put out of order', async () => {
		const store = await open();
		const none = { early: 0, replaces: 0 };
		const before = store.chaptersOf('b1').findIndex((c) => c.id === 'b1-c9') - 1;
		expect(store.moveProblems('b1-c9', store.chaptersOf('b1')[before].id)).toEqual(none);

		// A chapter with facts in it, put before the subjects in them appear.
		const entity = store.firstName('e1')!;
		entity.chapterId = 'b1-c5';
		store.facts = [
			{ ...store.fact('x6')!, entityId: 'e1', relatedEntityId: null, supersedesFactId: null },
			{
				...store.fact('x7')!,
				entityId: 'e1',
				relatedEntityId: null,
				chapterId: 'b1-c7',
				supersedesFactId: 'x6'
			}
		];
		expect(store.moveProblems('b1-c6', 'b1-c2')).toEqual({ early: 1, replaces: 0 });
		expect(store.moveProblems('b1-c7', 'b1-c5')).toEqual({ early: 0, replaces: 1 });
		expect(store.moveProblems('b1-c7', 'b1-c2')).toEqual({ early: 1, replaces: 1 });
	});

	it('deletes an empty chapter anywhere in a book, but not one in use', async () => {
		const store = await open();
		store.setChapter('b1-c11');
		store.deleteChapter('b1-c11');
		expect(labels(store)).not.toContain('11');
		expect(store.chapterId).toBe('b1-c10');
		store.deleteChapter('b1-c1');
		expect(labels(store)).toContain('1');
	});
});
