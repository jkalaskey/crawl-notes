<!--
	Shared frame for the authoring screens (Log facts, New subject, Search, Books, and
	each subject's page): the header, the fonts and styles, and one store they
	all read from. It loads everything from Supabase, then shows the screen.
-->
<script lang="ts">
	import '#lib/entry/entry.css';
	import { CleanupStore, setCleanupStore } from '#lib/cleanup/store.svelte.ts';
	import FirstChapter from '#lib/entry/FirstChapter.svelte';
	import { SaveQueue } from '#lib/entry/queue.svelte.ts';
	import RefusedSaves from '#lib/entry/RefusedSaves.svelte';
	import { createSender, loadSnapshot } from '#lib/entry/remote.ts';
	import SessionHeader from '#lib/entry/SessionHeader.svelte';
	import { setEntryStore } from '#lib/entry/store.svelte.ts';
	import { browserSupabase } from '#lib/supabase.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	// Set up once; the account can't change without leaving these screens.
	// svelte-ignore state_referenced_locally
	const owner = data.userId;
	const supabase = browserSupabase();
	const store = new CleanupStore({
		queue: new SaveQueue(createSender(supabase), localStorage, owner),
		load: () => loadSnapshot(supabase),
		storage: localStorage,
		owner
	});
	// The same store twice: the entry form's parts only know the smaller one.
	setEntryStore(store);
	setCleanupStore(store);

	void store.refresh();
	// Send anything left over from last time.
	void store.queue.flush();

	// Keeps half-filled forms on the device: runs whenever a draft changes.
	$effect(() => {
		if (store.loaded) store.saveDrafts();
	});
</script>

<svelte:head>
	<link rel="preconnect" href="https://fonts.googleapis.com" />
	<link
		rel="stylesheet"
		href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@500;600&family=JetBrains+Mono:wght@400;500&display=swap"
	/>
</svelte:head>

<svelte:window ononline={() => store.comeBack()} />
<svelte:document
	onvisibilitychange={() => {
		if (document.visibilityState === 'visible') store.comeBack();
	}}
/>

<SessionHeader />

{#if store.loaded}
	<RefusedSaves />
	{#if store.chapterId}
		{@render children()}
	{:else}
		<FirstChapter />
	{/if}
{:else if store.loadError}
	<div class="message" role="alert">
		<p>Couldn’t load your notes. {store.loadError}</p>
		<button type="button" class="button" onclick={() => store.refresh()}>Try again</button>
	</div>
{:else}
	<p class="message" role="status">Loading…</p>
{/if}

<style>
	.message {
		max-width: 1280px;
		margin: 0 auto;
		padding: 24px 32px;
		box-sizing: border-box;
	}

	@media (max-width: 640px) {
		.message {
			padding: 16px 12px;
		}
	}
</style>
