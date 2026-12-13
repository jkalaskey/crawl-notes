<!--
	"This chapter": every fact logged in the current chapter, in order.
	Grouped facts sit under their lead fact. "+ Related fact" starts a new
	fact grouped under that one. "Edit" opens the Edit fact dialog.
-->
<script lang="ts">
	import type { EntryStore } from './store.svelte';
	import type { Fact } from './types';

	type Props = {
		store: EntryStore;
		leadId: string | null;
		onrelate: (fact: Fact) => void;
		onedit: (fact: Fact) => void;
	};

	let { store, leadId, onrelate, onedit }: Props = $props();

	const inChapter = $derived(
		store.facts
			.filter((f) => f.chapterId === store.chapterId)
			.sort((a, b) => a.sequence - b.sequence)
	);
	const leads = $derived(inChapter.filter((f) => !f.parentFactId));
	const groupOf = (id: string) => inChapter.filter((f) => f.parentFactId === id);
	const newEntities = $derived(
		new Set(inChapter.filter((f) => store.entity(f.entityId)?.isNew).map((f) => f.entityId)).size
	);
</script>

{#snippet card(fact: Fact, grouped: boolean)}
	{@const subject = store.entity(fact.entityId)}
	{@const similar = store.similarFact(fact)}
	{@const sync = store.syncState(fact.id)}
	<article
		class="fact"
		id={`fact-${fact.id}`}
		class:flagged={!!similar}
		class:grouped
		class:active={fact.id === leadId}
	>
		<div class="meta">
			<span class="chip">{store.kind(fact.kindId)?.name}</span>
			<span class="subject">{subject?.name}</span>
			<!-- A template's sentence already says "×5"; typed text might not. -->
			{#if fact.body && fact.quantity && fact.quantity > 1}
				<span class="chip">×{fact.quantity}</span>
			{/if}
			{#if subject?.isNew}<span class="chip new">New entity</span>{/if}
			<span class="sync-state {sync}">
				{#if sync === 'saving'}Saving…{:else if sync === 'unsynced'}Not synced{:else if sync === 'refused'}Couldn’t
					be saved{/if}
			</span>
		</div>
		<p class="text">{store.factSentence(fact)}</p>
		{#if fact.tagIds.length}
			<p class="extra">
				{#each fact.tagIds as id (id)}<span class="chip">
						{store.tags.find((t) => t.id === id)?.name}
					</span>{/each}
			</p>
		{/if}
		{#if similar}
			<!-- Opens to show the other fact's text. -->
			<details class="flag">
				<summary>
					Similar to a fact in {similar.chapterId === fact.chapterId
						? 'this chapter'
						: store.chapterName(similar.chapterId)}. <span class="compare">Compare</span>
				</summary>
				<p>{store.factSentence(similar)}</p>
			</details>
		{/if}
		<div class="actions">
			{#if !grouped}
				<button type="button" class="button quiet" onclick={() => onrelate(fact)}>
					+ Related fact
				</button>
			{/if}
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
		</div>
	</article>
{/snippet}

<section class="card list" aria-labelledby="chapter-title">
	<div class="head">
		<h2 id="chapter-title">This chapter</h2>
		<span class="hint">
			{inChapter.length}
			{inChapter.length === 1 ? 'fact' : 'facts'}{newEntities ? ` · ${newEntities} new` : ''}
		</span>
	</div>

	{#if leads.length === 0}
		<p class="hint">Nothing logged in {store.chapterName(store.chapterId)} yet.</p>
	{:else}
		<ol>
			{#each leads as fact (fact.id)}
				<li>
					{@render card(fact, false)}
					{#if groupOf(fact.id).length}
						<ol class="group" aria-label="Related facts">
							{#each groupOf(fact.id) as child (child.id)}
								<li>{@render card(child, true)}</li>
							{/each}
						</ol>
					{/if}
				</li>
			{/each}
		</ol>
	{/if}
</section>

<style>
	.list {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 20px;
	}

	.head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 8px;
	}

	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 1.125rem;
	}

	ol {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.group {
		margin: 6px 0 0 16px;
		padding-left: 12px;
		border-left: 2px solid var(--line-strong);
		gap: 6px;
	}

	.fact {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 12px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
	}

	.fact.grouped {
		padding: 8px 12px;
	}

	.fact.active {
		border-color: var(--accent);
		box-shadow: 0 0 0 1px var(--accent);
	}

	.fact.flagged {
		border-color: var(--warn-line);
		background: var(--warn-wash);
	}

	.fact p {
		margin: 0;
	}

	.meta,
	.extra {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		font-size: 0.75rem;
	}

	.subject {
		color: var(--ink-soft);
	}

	.chip.new {
		background: var(--accent-wash);
		color: var(--accent-ink);
	}

	.sync-state {
		margin-left: auto;
		color: var(--ink-soft);
	}

	.sync-state.unsynced {
		color: var(--warn-ink);
		font-weight: 500;
	}

	.sync-state.refused {
		color: var(--danger);
		font-weight: 500;
	}

	.text {
		font-size: 0.875rem;
	}

	.flag {
		font-size: 0.75rem;
		color: var(--warn-ink);
	}

	.flag summary {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 4px;
		min-height: var(--touch);
		cursor: pointer;
	}

	.compare {
		color: var(--accent-ink);
		text-decoration: underline;
	}

	/* Lines the buttons' text up with the card's, without making it taller. */
	.actions {
		display: flex;
		margin: 0 0 -8px -12px;
	}

	.actions .button {
		padding: 0 12px;
		font-size: var(--text-sm);
	}
</style>
