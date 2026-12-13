<!--
	"Replaces an older fact": marks that a fact is a retcon, a correction inside
	the story, or a lie revealed. Readers see the older fact until they reach
	this one. It lists earlier facts about the same subject, those of the same
	Kind first. (Fixing a typo isn't this: that's editing the older fact.)
-->
<script lang="ts">
	import Combobox from '#lib/entry/Combobox.svelte';
	import type { Fact } from '#lib/entry/types.ts';
	import { matches, searchWords } from './search';
	import type { CleanupStore } from './store.svelte';

	type Props = {
		store: CleanupStore;
		id: string;
		value: string | null; // the older fact's id
		candidates: Fact[];
	};

	let { store, id, value = $bindable(), candidates }: Props = $props();

	// How many to list before anything is typed.
	const SHORT_LIST = 8;

	let query = $state('');

	const picked = $derived(store.fact(value));
	const words = $derived(searchWords(query));
	const found = $derived(
		words.length
			? candidates.filter((f) =>
					matches(words, `${store.kind(f.kindId)?.name} ${store.factSentence(f)}`)
				)
			: candidates.slice(0, SHORT_LIST)
	);
	const hidden = $derived(words.length ? 0 : candidates.length - SHORT_LIST);
</script>

{#if picked}
	<div class="picked">
		<div>
			<p class="hint">Replaces · {store.chapterName(picked.chapterId)}</p>
			<p>{store.factSentence(picked)}</p>
		</div>
		<button type="button" class="button" onclick={() => (value = null)}>Don’t replace</button>
	</div>
{:else if candidates.length}
	<Combobox
		{id}
		label="Replaces an older fact"
		optional
		bind:query
		options={found.map((f) => ({
			id: f.id,
			label: store.factSentence(f),
			hint: store.chapterName(f.chapterId)
		}))}
		onpick={(option) => {
			value = option.id;
			query = '';
		}}
		placeholder="Words from the older fact"
		note={hidden > 0 ? `${hidden} more. Type to search.` : undefined}
	/>
{/if}

<style>
	p {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.picked {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 12px 14px;
		border-left: 4px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--subtle);
	}
</style>
