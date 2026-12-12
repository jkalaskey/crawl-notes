<!--
	Adds tags to a fact. Type to find a tag; close spellings of an existing
	tag show "Did you mean…?" first, so near-duplicates don't pile up.
-->
<script lang="ts">
	import Combobox, { type Option } from './Combobox.svelte';
	import { nearMatches, normalizeName } from './similar';
	import type { EntryStore } from './store.svelte';

	type Props = { store: EntryStore; id: string; value: string[] };

	let { store, id, value = $bindable([]) }: Props = $props();

	let query = $state('');

	const available = $derived(store.tags.filter((t) => !value.includes(t.id)));

	const options = $derived.by((): Option[] => {
		const q = normalizeName(query);
		const byUse = [...available].sort((a, b) => b.uses - a.uses);
		if (!q) return byUse.slice(0, 6).map(asOption);

		const matches = byUse.filter((t) => normalizeName(t.name).includes(q));
		const near = nearMatches(query, available).filter((t) => !matches.includes(t));
		const exists = store.findTag(query) !== null;

		return [
			...near.slice(0, 2).map((t) => ({
				...asOption(t),
				label: `Did you mean ${t.name}?`,
				tone: 'suggest' as const
			})),
			...matches.map(asOption),
			...(exists
				? []
				: [{ id: 'create', label: `+ Create tag “${query.trim()}”`, tone: 'create' as const }])
		];
	});

	function asOption(t: { id: string; name: string; uses: number }): Option {
		return { id: t.id, label: t.name, hint: t.uses ? `used ${t.uses}×` : 'new' };
	}

	function onpick(option: Option) {
		const id = option.id === 'create' ? store.addTag(query).id : option.id;
		if (!value.includes(id)) value = [...value, id];
		query = '';
		return true; // stay open to add another
	}

	function remove(id: string) {
		value = value.filter((v) => v !== id);
	}
</script>

<Combobox {id} label="Tags" optional bind:query {options} {onpick} placeholder="Add a tag">
	{#snippet chips()}
		{#each value as id (id)}
			{@const tag = store.tags.find((t) => t.id === id)}
			<span class="tag">
				{tag?.name}
				<button type="button" aria-label={`Remove tag ${tag?.name}`} onclick={() => remove(id)}>
					×
				</button>
			</span>
		{/each}
	{/snippet}
</Combobox>

<style>
	.tag {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		padding-left: 10px;
		border-radius: 8px;
		background: var(--canvas);
	}

	button {
		/* 44px tap area; the negative margin keeps the chip compact. */
		width: 44px;
		height: 44px;
		margin: -6px 0;
		border: none;
		background: none;
		color: var(--ink-soft);
		cursor: pointer;
		font-size: 1.125rem;
	}
</style>
