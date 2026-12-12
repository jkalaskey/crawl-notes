<!--
	PROTOTYPE (Phase 4): the cleanup screens, with placeholder data. Nothing
	here reads from or writes to Supabase, and a reload starts over. Once a
	screen is approved it moves to the (authoring) folder, next to Log facts,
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

	const { data, names, typeReveals } = cleanupSnapshot();
	const store = new CleanupStore({
		// Says "saved" to everything without sending it anywhere.
		queue: new SaveQueue(
			async (job) => ({ status: 'saved', id: job.args.p_id }),
			noStorage,
			'prototype'
		),
		load: async () => data,
		storage: noStorage,
		owner: 'prototype'
	});
	store.names = names;
	store.typeReveals = typeReveals;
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

<SessionHeader prototype />

{#if store.loaded}{@render children()}{/if}
