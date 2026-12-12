import { describe, expect, it } from 'vitest';
import { EntryStore } from './store.svelte';

// Half-filled forms live in the store so switching screens doesn't lose them.
describe('fact draft', () => {
	it('keeps the subject and the lead after a save, and clears the rest', () => {
		const store = new EntryStore();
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
			...new EntryStore().factDraft,
			leadId: 'f1',
			subjectId: 'e1'
		});
	});

	it('counts as a fact under way once a Kind is picked', () => {
		const store = new EntryStore();
		store.factDraft.subjectId = 'e1';
		expect(store.factInProgress).toBe(false);
		store.factDraft.kindId = 'k-Level';
		expect(store.factInProgress).toBe(true);
	});

	it('changes only the subject when logging a fact about another one', () => {
		const store = new EntryStore();
		Object.assign(store.factDraft, { subjectId: 'e1', aboutId: 'e3', body: 'Test text' });
		store.startFactAbout('e2');
		expect(store.factDraft).toMatchObject({ subjectId: 'e2', aboutId: 'e3', body: 'Test text' });
	});

	it('never leaves a fact pointing at its own subject', () => {
		const store = new EntryStore();
		Object.assign(store.factDraft, { subjectId: 'e1', aboutId: 'e3' });
		store.startFactAbout('e3');
		expect(store.factDraft.aboutId).toBeNull();
	});
});

// The pickers list subjects in this order, and only show the first few.
describe('recent subjects', () => {
	const ids = (store: EntryStore) => store.recentEntities.map((e) => e.id);

	it('puts a new subject first', () => {
		const store = new EntryStore();
		const { id } = store.addEntity('[Item C]', store.entityTypes[0].id);
		expect(ids(store)[0]).toBe(id);
	});

	it("puts a saved fact's subject first, then its About, and keeps every subject once", () => {
		const store = new EntryStore();
		store.saveFact({ ...store.facts[0], entityId: 'e7', relatedEntityId: 'e3' });
		expect(ids(store).slice(0, 2)).toEqual(['e7', 'e3']);
		expect([...ids(store)].sort()).toEqual(store.entities.map((e) => e.id).sort());
	});
});
