<!--
	Shared frame for the authoring screens (Log facts, New subject): the
	header, the fonts and styles, and one store both screens read from.
-->
<script lang="ts">
	import '#lib/entry/entry.css';
	import SessionHeader from '#lib/entry/SessionHeader.svelte';
	import { EntryStore, setEntryStore } from '#lib/entry/store.svelte.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	setEntryStore(new EntryStore());
</script>

<svelte:head>
	<link rel="preconnect" href="https://fonts.googleapis.com" />
	<link
		rel="stylesheet"
		href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@500;600&family=JetBrains+Mono:wght@400;500&display=swap"
	/>
</svelte:head>

<SessionHeader />

{@render children()}
