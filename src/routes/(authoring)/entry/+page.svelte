<!--
	Fact entry. See src/lib/entry/ for the pieces.
-->
<script lang="ts">
	import EditFact from '#lib/cleanup/EditFact.svelte';
	import { getCleanupStore } from '#lib/cleanup/store.svelte.ts';
	import ChapterList from '#lib/entry/ChapterList.svelte';
	import FactForm from '#lib/entry/FactForm.svelte';
	import type { Fact } from '#lib/entry/types.ts';

	const store = getCleanupStore();

	let editFact: EditFact;

	// `draft.leadId` is the lead fact, while adding facts grouped under it.
	const draft = $derived(store.factDraft);
	const lead = $derived(store.facts.find((f) => f.id === draft.leadId) ?? null);

	// A lead fact lives in one chapter. Moving to another chapter ends the group.
	$effect(() => {
		if (lead && lead.chapterId !== store.chapterId) draft.leadId = null;
	});

	function relate(fact: Fact) {
		draft.leadId = fact.id;
		// A related fact is often about someone else, so start at the subject.
		document.querySelector<HTMLElement>('[data-field="subject"] :is(input, button)')?.focus();
	}
</script>

<svelte:head>
	<title>Fact entry · Crawl Notes</title>
</svelte:head>

<main class="layout">
	<div class="form-column">
		<FactForm {store} bind:leadId={draft.leadId} leadText={lead ? store.factSentence(lead) : ''} />
	</div>

	<div class="list-column">
		<ChapterList
			{store}
			leadId={draft.leadId}
			onrelate={relate}
			onedit={(fact) => editFact.open(fact)}
		/>
	</div>
</main>

<EditFact bind:this={editFact} {store} />

<style>
	.layout {
		max-width: 1280px;
		margin: 0 auto;
		padding: 24px 32px 48px;
		box-sizing: border-box;
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 24px;
	}

	/* Side by side when both fit, the list drops below the form when they don't. */
	.form-column {
		flex: 999 1 560px;
		min-width: 0;
	}

	.list-column {
		flex: 1 1 320px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	@media (max-width: 640px) {
		.layout {
			padding: 12px 12px 32px;
			gap: 16px;
		}
	}
</style>
