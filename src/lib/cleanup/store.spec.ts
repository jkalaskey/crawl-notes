import { describe, expect, it } from 'vitest';
import { SaveQueue, type DeviceStorage } from '#lib/entry/queue.svelte.ts';
import type { NewFact } from '#lib/entry/types.ts';
import { cleanupSnapshot } from './fixtures';
import { CleanupStore } from './store.svelte';

const storage: DeviceStorage = {
	length: 0,
	key: () => null,
	getItem: () => null,
	setItem: () => {},
	removeItem: () => {}
};

async function open() {
	const { data, names, typeReveals } = cleanupSnapshot();
	const store = new CleanupStore({
		queue: new SaveQueue(async (job) => ({ status: 'saved', id: job.args.p_id }), storage, 'test'),
		load: async () => data,
		storage,
		owner: 'test'
	});
	await store.refresh();
	store.names = names;
	store.typeReveals = typeReveals;
	return store;
}

/** A saved fact, in the shape updateFact() takes, with some changes. */
function edited(store: CleanupStore, id: string, changes: Partial<NewFact> = {}): NewFact {
	const { id: _, chapterId: __, sequence: ___, ...fields } = store.fact(id)!;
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

describe('editing a fact', () => {
	it('moves a lead fact’s group along, after what’s already in the chapter', async () => {
		const store = await open();
		store.updateFact('f4', edited(store, 'f4'), 'b1-c6');
		expect(store.fact('f4')).toMatchObject({ chapterId: 'b1-c6', sequence: 3 });
		expect(store.fact('f5')).toMatchObject({ chapterId: 'b1-c6', sequence: 4 });
	});

	it('corrects the name a New name fact recorded', async () => {
		const store = await open();
		store.updateFact('x7', edited(store, 'x7', { newName: '[Nickname B]' }), 'b1-c7');
		expect(store.namesOf('e1').map((n) => [n.name, n.chapterId])).toEqual([
			['Test Character', 'b1-c1'],
			['[Nickname B]', 'b1-c7']
		]);
	});

	it('drops the name when the fact’s Kind no longer adds one', async () => {
		const store = await open();
		const changes = { kindId: 'k-Trait', newName: null, newNameTypeId: null };
		store.updateFact('x7', edited(store, 'x7', changes), 'b1-c6');
		expect(store.namesOf('e1')).toHaveLength(1);
	});
});

describe('deleting a fact', () => {
	it('takes the type it recorded with it', async () => {
		const store = await open();
		expect(store.entity('e2')!.subtypeId).toBe('s2');
		store.deleteFact('x8');
		expect(store.entity('e2')!.subtypeId).toBeNull();
	});

	it('leaves a lead fact alone while others are grouped under it', async () => {
		const store = await open();
		store.deleteFact('f4');
		expect(store.fact('f4')).not.toBeNull();
	});
});

describe('editing a subject', () => {
	it('changes its first name, type, and chapter', async () => {
		const store = await open();
		store.updateSubject('e3', {
			name: '[Boss A]',
			displayNameId: 'name-e3',
			chapterId: 'b1-c3',
			typeId: 't-Boss',
			subtypeId: null,
			internalName: '',
			notes: ''
		});
		expect(store.entity('e3')).toMatchObject({
			name: '[Boss A]',
			typeId: 't-Boss',
			firstChapterId: 'b1-c3'
		});
	});
});

describe('typeBefore', () => {
	it('ignores the fact’s own type change', async () => {
		const store = await open();
		expect(store.typeBefore('e2', store.fact('x8')!)).toMatchObject({ subtypeId: null });
	});
});
