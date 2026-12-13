<!--
	PROTOTYPE (Phase 4, part 3): merging subjects, and the Terms screen. Every
	authoring screen is also here under /prototype, running on placeholder data,
	so a merge can be followed from one screen to the next. Nothing reads from
	or writes to Supabase, and a reload starts over. Once it's approved, the new
	parts move to the (authoring) folder and this one goes away.
-->
<script lang="ts">
	import '#lib/entry/entry.css';
	import { beforeNavigate, goto } from '$app/navigation';
	import { CleanupStore, setCleanupStore } from '#lib/cleanup/store.svelte.ts';
	import { SaveQueue, type DeviceStorage } from '#lib/entry/queue.svelte.ts';
	import SessionHeader from '#lib/entry/SessionHeader.svelte';
	import { setEntryStore } from '#lib/entry/store.svelte.ts';
	import type { LayoutProps } from './$types';
	import { placeholderData } from './placeholderData';

	let { children }: LayoutProps = $props();

	// The screens link to each other's real addresses. Stay in the prototype.
	beforeNavigate((navigation) => {
		const path = navigation.to?.url.pathname;
		if (!path || path.startsWith('/prototype')) return;
		navigation.cancel();
		void goto(`/prototype${path}`);
	});

	// Stands in for the browser's storage, and remembers nothing.
	const noStorage: DeviceStorage = {
		length: 0,
		key: () => null,
		getItem: () => null,
		setItem: () => {},
		removeItem: () => {}
	};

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
