// The save queue: how nothing gets lost when a save fails (hard rule 8).
//
// Everything the forms save becomes a "job": the name of a database function
// and its inputs (see supabase/migrations/, …_save_functions.sql,
// …_edit_functions.sql, and …_chapter_functions.sql). A job is written to
// this device first, then sent. It's only removed from the device once the
// database says it has it. So closing the tab, losing signal, or a server
// error never loses anything: whatever is left is sent next time.
//
// Jobs go one at a time, oldest first, because later ones can depend on
// earlier ones (a fact about a subject that was just added).
//
// Sending the same job twice is harmless. The app makes each row's ID before
// saving, and the database functions ignore an ID they already have.

import type { Database } from '#lib/database.types.ts';
import { newId } from './id';

type Functions = Database['public']['Functions'];

// The database functions the screens can call.
export type SaveName =
	| 'add_chapter'
	| 'insert_chapter'
	| 'update_chapter'
	| 'remove_chapter'
	| 'set_book_released'
	| 'set_current_chapter'
	| 'add_entity_type'
	| 'add_entity_subtype'
	| 'add_name_type'
	| 'add_tag'
	| 'add_kind'
	| 'set_kind_for_type'
	| 'save_entity'
	| 'save_fact'
	| 'update_entity'
	| 'update_fact'
	| 'delete_entity'
	| 'delete_fact';

export type SaveArgs<F extends SaveName> = Functions[F]['Args'];

// One type per function, so checking `job.fn` also tells TypeScript which
// inputs `job.args` has.
export type Job = {
	[F in SaveName]: {
		key: string; // where it's kept on the device; also its place in line
		fn: F;
		args: SaveArgs<F>;
		problem?: string; // why the database refused it, if it did
	};
}[SaveName];

// What can come back from sending a job.
export type Outcome =
	// `id` is the row that now holds it. It differs from the job's own ID when
	// the other device had already added the same thing, and is empty when the
	// database left things as they were (a chapter that turned out to be in use).
	| { status: 'saved'; id: string | null }
	| { status: 'offline' } // didn't get through; try again later
	| { status: 'signed-out' } // needs a sign-in, then try again
	| { status: 'refused'; message: string }; // got through, and the database said no

export type Send = (job: Job) => Promise<Outcome>;

// The parts of the browser's localStorage the queue uses (tests pass a stand-in).
export type DeviceStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

// Seconds to wait before each retry. The last one repeats.
const RETRY_SECONDS = [2, 5, 15, 30, 60];

/** A copy of something with one ID swapped for another, wherever it appears. */
export function swapId<T>(value: T, oldId: string, newId: string): T {
	return JSON.parse(JSON.stringify(value).replaceAll(oldId, newId));
}

export class SaveQueue {
	// `$state.raw`: the list is replaced, never edited in place.
	jobs = $state.raw<Job[]>([]);
	// Why nothing is being sent right now, if something is stopping it.
	waiting = $state<'offline' | 'signed-out' | null>(null);

	// Called when a save ended up somewhere other than the job's own ID.
	onmismatch: (oldId: string, newId: string | null) => void = () => {};

	private sending = false;
	private failures = 0;
	private timer: ReturnType<typeof setTimeout> | undefined;
	private added = 0;
	private prefix: string;

	// `owner` is the signed-in account, so two accounts on one device never
	// send each other's saves.
	constructor(
		private send: Send,
		private storage: DeviceStorage,
		owner: string
	) {
		this.prefix = `crawl-notes:save:${owner}:`;
		this.jobs = this.readDevice();
	}

	// Each job has its own entry on the device (not one big list), so two tabs
	// can add and remove jobs without overwriting each other's.
	private readDevice(): Job[] {
		const keys: string[] = [];
		for (let i = 0; i < this.storage.length; i++) {
			const key = this.storage.key(i);
			if (key?.startsWith(this.prefix)) keys.push(key);
		}
		return keys.sort().flatMap((key) => {
			try {
				return [{ ...JSON.parse(this.storage.getItem(key)!), key } as Job];
			} catch {
				return []; // Unreadable. Leave it on the device rather than delete it.
			}
		});
	}

	private writeDevice(job: Job) {
		try {
			this.storage.setItem(job.key, JSON.stringify({ fn: job.fn, args: job.args }));
		} catch {
			// Storage full or blocked. The job still waits in memory and gets sent.
		}
	}

	private newKey() {
		// Time first, then a counter, so keys sort in the order jobs were added.
		// The random end keeps two tabs apart.
		const counter = String(this.added++).padStart(6, '0');
		return `${this.prefix}${Date.now()}-${counter}-${newId().slice(0, 8)}`;
	}

	add<F extends SaveName>(fn: F, args: SaveArgs<F>): Job {
		// Only the latest chapter matters, so drop earlier ones still waiting.
		if (fn === 'set_current_chapter') {
			for (const job of this.jobs) if (job.fn === fn) this.remove(job.key);
		}
		const job = { key: this.newKey(), fn, args } as Job;
		this.writeDevice(job);
		this.jobs = [...this.jobs, job];
		void this.flush();
		return job;
	}

	/** Takes a job out for good. Used once it's saved, or when Justin discards it. */
	remove(key: string) {
		this.storage.removeItem(key);
		this.jobs = this.jobs.filter((job) => job.key !== key);
	}

	/** Puts refused jobs back in line, then sends everything. */
	retryRefused() {
		this.jobs = this.jobs.map((job) => ({ ...job, problem: undefined }));
		return this.flush();
	}

	/** Sends what's waiting, oldest first, until it's all gone or something stops it. */
	async flush() {
		if (this.sending) return; // Already going; it will get to new jobs too.
		this.sending = true;
		clearTimeout(this.timer);
		try {
			let job: Job | undefined;
			while ((job = this.jobs.find((j) => !j.problem))) {
				const outcome = await this.send(job).catch((): Outcome => ({ status: 'offline' }));

				if (outcome.status === 'offline' || outcome.status === 'signed-out') {
					this.waiting = outcome.status;
					const seconds = RETRY_SECONDS[Math.min(this.failures++, RETRY_SECONDS.length - 1)];
					this.timer = setTimeout(() => this.flush(), seconds * 1000);
					return;
				}

				this.waiting = null;
				this.failures = 0;
				if (outcome.status === 'refused') this.refuse(job, outcome.message);
				else this.finish(job, outcome.id);
			}
			this.waiting = null;
		} finally {
			this.sending = false;
		}
	}

	private refuse(job: Job, message: string) {
		if (job.fn === 'set_current_chapter') {
			this.remove(job.key); // Only a bookmark. Nothing Justin wrote is lost.
			return;
		}
		// Keep it, and carry on with the rest. It's tried again when the page
		// loads, or from the "couldn't be saved" notice.
		this.jobs = this.jobs.map((j) => (j.key === job.key ? { ...j, problem: message } : j));
	}

	private finish(job: Job, id: string | null) {
		this.remove(job.key);
		const oldId = job.args.p_id;
		if (id === oldId) return;
		if (id) {
			// The other device had already added it. Point what's still waiting
			// at that one (a fact using the tag, for example).
			this.jobs = this.jobs.map((j) =>
				JSON.stringify(j.args).includes(oldId) ? { ...j, args: swapId(j.args, oldId, id) } : j
			) as Job[];
			for (const j of this.jobs) this.writeDevice(j);
		}
		this.onmismatch(oldId, id);
	}
}
