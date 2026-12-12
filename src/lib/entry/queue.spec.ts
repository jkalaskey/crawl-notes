import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SaveQueue, type DeviceStorage, type Job, type Outcome } from './queue.svelte';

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

/** A queue whose "database" answers with whatever `answer` returns. */
function setup(answer: (job: Job) => Outcome | Promise<Outcome>, storage = fakeStorage()) {
	const sent: Job[] = [];
	const queue = new SaveQueue(
		async (job) => {
			sent.push(job);
			return answer(job);
		},
		storage,
		'test-user'
	);
	return { queue, sent, storage };
}

const saved = (job: Job): Outcome => ({ status: 'saved', id: job.args.p_id });
const offline = (): Outcome => ({ status: 'offline' });
const tag = (id: string) => ({ p_id: id, p_name: `[Tag ${id}]` });
const fact = (id: string, more = {}) => ({
	p_id: id,
	p_entity_id: 'e1',
	p_kind_id: 'k1',
	p_chapter_id: 'c1',
	...more
});
const ids = (jobs: Job[]) => jobs.map((j) => j.args.p_id);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

describe('save queue', () => {
	it('sends jobs one at a time, in order, and clears them once saved', async () => {
		let running = 0;
		const { queue, sent, storage } = setup(async (job) => {
			expect(++running).toBe(1);
			await new Promise((resolve) => setTimeout(resolve, 100));
			running--;
			return saved(job);
		});
		queue.add('add_tag', tag('a'));
		queue.add('save_fact', fact('b'));
		queue.add('save_fact', fact('c'));
		expect(storage.length).toBe(3); // on the device before anything is sent
		await settle(1000);
		expect(ids(sent)).toEqual(['a', 'b', 'c']);
		expect(queue.jobs).toEqual([]);
		expect(storage.length).toBe(0);
	});

	it('keeps everything while offline, then sends it in order', async () => {
		let online = false;
		const { queue, sent } = setup((job) => (online ? saved(job) : offline()));
		queue.add('save_fact', fact('a'));
		queue.add('save_fact', fact('b'));
		await settle();
		expect(queue.waiting).toBe('offline');
		expect(ids(queue.jobs)).toEqual(['a', 'b']);

		online = true;
		sent.length = 0;
		await settle(2000); // the first retry
		expect(ids(sent)).toEqual(['a', 'b']);
		expect(queue.jobs).toEqual([]);
		expect(queue.waiting).toBeNull();
	});

	it('treats an unexpected error while sending as offline', async () => {
		const { queue } = setup(() => {
			throw new Error('boom');
		});
		queue.add('save_fact', fact('a'));
		await settle();
		expect(queue.waiting).toBe('offline');
		expect(ids(queue.jobs)).toEqual(['a']);
	});

	it('picks up unsent jobs after the page reloads, in order', async () => {
		const before = setup(offline);
		before.queue.add('save_fact', fact('a'));
		before.queue.add('save_fact', fact('b'));
		await settle();

		const after = setup(saved, before.storage);
		expect(ids(after.queue.jobs)).toEqual(['a', 'b']);
		await after.queue.flush();
		expect(ids(after.sent)).toEqual(['a', 'b']);
		expect(before.storage.length).toBe(0);
	});

	it("doesn't overwrite what another tab has waiting", async () => {
		const one = setup(offline);
		const two = setup(offline, one.storage);
		one.queue.add('save_fact', fact('a'));
		two.queue.add('save_fact', fact('b'));
		await settle();
		expect(ids(setup(offline, one.storage).queue.jobs).sort()).toEqual(['a', 'b']);
	});

	it("doesn't pick up another account's jobs", () => {
		const { queue, storage } = setup(offline);
		queue.add('save_fact', fact('a'));
		const other = new SaveQueue(async () => offline(), storage, 'someone-else');
		expect(other.jobs).toEqual([]);
	});

	it('keeps a refused job, carries on with the rest, and can try it again', async () => {
		let refuse = true;
		const { queue, storage } = setup((job) =>
			refuse && job.args.p_id === 'a' ? { status: 'refused', message: 'No.' } : saved(job)
		);
		queue.add('save_fact', fact('a'));
		queue.add('save_fact', fact('b'));
		await settle();
		expect(queue.jobs).toMatchObject([{ args: { p_id: 'a' }, problem: 'No.' }]);
		expect(storage.length).toBe(1);

		refuse = false;
		await queue.retryRefused();
		expect(queue.jobs).toEqual([]);
	});

	it('switches waiting jobs to the ID the database already had', async () => {
		const { queue, sent } = setup((job) =>
			job.fn === 'add_tag' ? { status: 'saved', id: 'existing' } : saved(job)
		);
		const mismatches: unknown[] = [];
		queue.onmismatch = (...args) => mismatches.push(args);
		queue.add('add_tag', tag('mine'));
		queue.add('save_fact', fact('a', { p_tag_ids: ['mine', 'other'] }));
		await settle();
		expect(mismatches).toEqual([['mine', 'existing']]);
		expect(sent[1].args).toMatchObject({ p_id: 'a', p_tag_ids: ['existing', 'other'] });
	});

	it('only keeps the latest current chapter', async () => {
		const { queue } = setup(offline);
		queue.add('set_current_chapter', { p_id: 'c1' });
		queue.add('save_fact', fact('a'));
		queue.add('set_current_chapter', { p_id: 'c2' });
		await settle();
		expect(ids(queue.jobs)).toEqual(['a', 'c2']);
	});

	it('still saves when the device storage is full', async () => {
		const storage = fakeStorage();
		storage.setItem = () => {
			throw new Error('QuotaExceededError');
		};
		const { queue, sent } = setup(saved, storage);
		queue.add('save_fact', fact('a'));
		await settle();
		expect(ids(sent)).toEqual(['a']);
	});
});
