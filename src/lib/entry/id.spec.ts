import { afterEach, describe, expect, it, vi } from 'vitest';
import { snapshot } from './fixtures';
import { newId } from './id';
import { SaveQueue, type Job } from './queue.svelte';
import { EntryStore } from './store.svelte';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// What a phone's browser offers on a plain http:// address: no randomUUID.
function plainHttp() {
	vi.stubGlobal('crypto', {
		getRandomValues: crypto.getRandomValues.bind(crypto)
	});
}

afterEach(() => vi.unstubAllGlobals());

describe('newId', () => {
	it('makes a valid, different ID each time', () => {
		expect(newId()).toMatch(UUID_V4);
		expect(newId()).not.toBe(newId());
	});

	it('does the same on a plain http:// address', () => {
		plainHttp();
		const ids = Array.from({ length: 500 }, newId);
		for (const id of ids) expect(id).toMatch(UUID_V4);
		expect(new Set(ids).size).toBe(ids.length);
	});
});

describe('saving on a plain http:// address', () => {
	it('adds a subject and sends it', async () => {
		plainHttp();
		const items = new Map<string, string>();
		const storage = {
			get length() {
				return items.size;
			},
			key: (i: number) => [...items.keys()][i] ?? null,
			getItem: (key: string) => items.get(key) ?? null,
			setItem: (key: string, value: string) => void items.set(key, value),
			removeItem: (key: string) => void items.delete(key)
		};
		const sent: Job[] = [];
		const queue = new SaveQueue(
			async (job) => {
				sent.push(job);
				return { status: 'saved', id: job.args.p_id };
			},
			storage,
			'test-user'
		);
		const store = new EntryStore({
			queue,
			load: async () => snapshot(),
			storage,
			owner: 'test-user'
		});
		await store.refresh();

		const added = store.addEntity('Test Character', store.entityTypes[0].id, null);

		expect(added.name).toBe('Test Character');
		expect(sent.map((job) => job.fn)).toEqual(['save_entity']);
	});
});
