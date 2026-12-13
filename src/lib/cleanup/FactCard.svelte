<!--
	One saved fact, with an Edit button. Used in the search results and on a
	subject's page. Names in the top line link to their subjects' pages, except
	the one whose page it's on (`pageId`).
-->
<script lang="ts">
	import type { Fact } from '#lib/entry/types.ts';
	import Highlight from './Highlight.svelte';
	import type { CleanupStore } from './store.svelte';

	type Props = {
		store: CleanupStore;
		fact: Fact;
		onedit: (fact: Fact) => void;
		pageId?: string; // the subject whose page this is on
		words?: string[]; // searched words to highlight
		showChapter?: boolean;
	};

	let { store, fact, onedit, pageId, words = [], showChapter = false }: Props = $props();

	const subject = $derived(store.entity(fact.entityId));
	const about = $derived(store.entity(fact.relatedEntityId));
	const lead = $derived(store.fact(fact.parentFactId));
	const older = $derived(store.fact(fact.supersedesFactId));
	const newer = $derived(store.replacedBy(fact.id));
</script>

<article class="fact" id={`fact-${fact.id}`}>
	<div class="body">
		<div class="meta">
			<span class="chip">{store.kind(fact.kindId)?.name}</span>
			{#if subject && subject.id !== pageId}
				<a href={`/subjects/${subject.id}`}>{subject.name}</a>
			{/if}
			{#if about && about.id !== pageId}
				<span class="soft">
					<span aria-hidden="true">→</span>
					<a href={`/subjects/${about.id}`}>{about.name}</a>
				</span>
			{/if}
			<!-- A template's sentence already says "×5"; typed text might not. -->
			{#if fact.body && fact.quantity && fact.quantity > 1}
				<span class="chip">×{fact.quantity}</span>
			{/if}
			{#if showChapter}<span class="soft">{store.chapterName(fact.chapterId)}</span>{/if}
		</div>

		<p class="text"><Highlight text={store.factSentence(fact)} {words} /></p>

		{#if lead}
			<p class="lead">Under: {store.factSentence(lead)}</p>
		{/if}
		{#if older}
			<p class="lead">Replaces: {store.factSentence(older)}</p>
		{/if}
		{#if newer}
			<p class="lead">
				Replaced in {store.chapterName(newer.chapterId)}: {store.factSentence(newer)}
			</p>
		{/if}

		{#if fact.tagIds.length}
			<div class="meta">
				{#each fact.tagIds as id (id)}
					<span class="chip">{store.tags.find((t) => t.id === id)?.name}</span>
				{/each}
			</div>
		{/if}
	</div>

	<!-- One the database refused to add isn't there to edit yet. -->
	{#if !store.neverSaved(fact.id)}
		<button
			type="button"
			class="button quiet"
			data-edit
			aria-label={`Edit fact: ${store.factSentence(fact)}`}
			onclick={() => onedit(fact)}
		>
			Edit
		</button>
	{/if}
</article>

<style>
	.fact {
		display: flex;
		align-items: flex-start;
		gap: 4px;
		padding: 12px 4px 12px 14px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--paper);
	}

	.body {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	p {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
		font-size: var(--text-sm);
	}

	/* The padding makes the links easier to tap; the margin takes it back, so
	   the card doesn't grow. */
	.meta a {
		display: inline-block;
		margin: -12px 0;
		padding: 12px 0;
		color: var(--accent-ink);
	}

	.soft,
	.lead {
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}

	.button {
		margin-top: -8px;
		padding: 0 12px;
		font-size: var(--text-sm);
	}
</style>
