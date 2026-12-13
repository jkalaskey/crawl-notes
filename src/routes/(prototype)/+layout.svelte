<!--
	PROTOTYPE (Phase 4, part 2): the Books screen, with placeholder data.
	Nothing here reads from or writes to Supabase, and a reload starts over.
	Once it's approved it moves to the (authoring) folder, next to Log facts,
	and gets the real data.
-->
<script lang="ts">
	import '#lib/entry/entry.css';
	import { cleanupSnapshot } from '#lib/cleanup/fixtures.ts';
	import { CleanupStore, setCleanupStore } from '#lib/cleanup/store.svelte.ts';
	import { SaveQueue, type DeviceStorage } from '#lib/entry/queue.svelte.ts';
	import SessionHeader from '#lib/entry/SessionHeader.svelte';
	import { setEntryStore } from '#lib/entry/store.svelte.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	// Stands in for the browser's storage, and remembers nothing.
	const noStorage: DeviceStorage = {
		length: 0,
		key: () => null,
		getItem: () => null,
		setItem: () => {},
		removeItem: () => {}
	};

	// Makes the first book as long as a real one, with Chapter 23 left out so
	// there's one to insert, and adds a side story with no chapters yet.
	function placeholderData() {
		const data = cleanupSnapshot();
		for (let n = 13; n <= 40; n++) {
			if (n === 23) continue;
			data.chapters.push({ id: `b1-c${n}`, bookId: 'b1', sortOrder: n, label: String(n) });
		}
		data.books[0].isReleased = false;
		data.books.push({
			id: 'b3',
			label: 'Test Side Story',
			title: 'Test Side Story',
			isReleased: false
		});
		return data;
	}

	const store = new CleanupStore({
		// Says "saved" to everything without sending it anywhere.
		queue: new SaveQueue(
			async (job) => ({ status: 'saved', id: job.args.p_id }),
			noStorage,
			'prototype'
		),
		load: async () => placeholderData(),
		storage: noStorage,
		owner: 'prototype'
	});
	setEntryStore(store);
	setCleanupStore(store);
	void store.refresh();
</script>

<svelte:head>
	<link rel="preconnect" href="https://fonts.googleapis.com" />
	<link
		rel="stylesheet"
		href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@500;600&family=JetBrains+Mono:wght@400;500&display=swap"
	/>
</svelte:head>

<SessionHeader />
<p class="prototype">Prototype with placeholder data. Nothing here is saved.</p>

{#if store.loaded}{@render children()}{/if}

<style>
	.prototype {
		margin: 0;
		padding: 8px 12px;
		background: var(--warn-wash);
		color: var(--warn-ink);
		font-size: var(--text-sm);
		text-align: center;
	}
</style>
