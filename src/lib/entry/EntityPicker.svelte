<!--
	Picks one entity: the Subject, or the About entity.
	Type a name to find one. If it doesn't exist, pick "+ Create" and then
	its type, without leaving the form. Close spellings show as
	"Did you mean…?" so the same thing isn't created twice.
-->
<script lang="ts">
	import Combobox, { type Option } from './Combobox.svelte';
	import { nearMatches, normalizeName } from './similar';
	import type { EntryStore } from './store.svelte';

	type Props = {
		store: EntryStore;
		id: string;
		label: string;
		value: string | null; // the picked entity's id
		allowedTypeIds?: string[]; // empty = any type
		excludeId?: string | null; // the About entity can't be the subject
		invalid?: boolean;
		describedby?: string;
	};

	let {
		store,
		id,
		label,
		value = $bindable(),
		allowedTypeIds = [],
		excludeId = null,
		invalid = false,
		describedby
	}: Props = $props();

	let query = $state('');
	// Set while choosing a type for a new entity: the name being created.
	let creating = $state<string | null>(null);
	let inputEl = $state<HTMLInputElement>();

	const picked = $derived(store.entity(value));

	// Editing the name while picking a type starts over.
	$effect(() => {
		if (creating !== null && query.trim() !== creating) creating = null;
	});

	const candidates = $derived(
		store.entities.filter(
			(e) =>
				e.id !== excludeId && (allowedTypeIds.length === 0 || allowedTypeIds.includes(e.typeId))
		)
	);

	const options = $derived.by((): Option[] => {
		if (creating !== null) {
			const types = store.entityTypes.filter(
				(t) => allowedTypeIds.length === 0 || allowedTypeIds.includes(t.id)
			);
			return types.map((t) => ({ id: `type:${t.id}`, label: t.name }));
		}

		const q = normalizeName(query);
		if (!q) return candidates.slice(0, 8).map(asOption);

		const matches = candidates.filter((e) => normalizeName(e.name).includes(q));
		const near = nearMatches(query, candidates).filter((e) => !matches.includes(e));
		const exact = candidates.some((e) => normalizeName(e.name) === q);

		return [
			...matches.map(asOption),
			...near.slice(0, 3).map((e) => ({
				...asOption(e),
				label: `Did you mean ${e.name}?`,
				tone: 'suggest' as const
			})),
			...(exact
				? []
				: [{ id: 'create', label: `+ Create “${query.trim()}”`, tone: 'create' as const }])
		];
	});

	function asOption(e: { id: string; name: string; typeId: string }): Option {
		return { id: e.id, label: e.name, hint: store.typeName(e.typeId) };
	}

	function onpick(option: Option) {
		if (option.id === 'create') {
			creating = query.trim();
			return true; // keep the list open to pick the type
		}
		if (option.id.startsWith('type:') && creating !== null) {
			value = store.addEntity(creating, option.id.slice(5)).id;
		} else {
			value = option.id;
		}
		creating = null;
		query = '';
	}

	function clear() {
		value = null;
		// Wait for the text field to come back, then focus it.
		queueMicrotask(() => inputEl?.focus());
	}
</script>

<Combobox
	{id}
	{label}
	bind:query
	bind:inputEl
	{options}
	{onpick}
	{invalid}
	{describedby}
	showInput={!picked}
	placeholder="Type a name"
	heading={creating !== null ? `Pick a type for “${creating}”` : undefined}
>
	{#snippet chips()}
		{#if picked}
			<span class="picked">
				{picked.name}
				<span class="type">{store.typeName(picked.typeId)}</span>
				{#if picked.isNew}<span class="new">New</span>{/if}
				<button
					type="button"
					aria-label={`Change ${label.toLowerCase()}: remove ${picked.name}`}
					onclick={clear}
				>
					×
				</button>
			</span>
		{/if}
	{/snippet}
</Combobox>

<style>
	.picked {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 2px 2px 2px 10px;
		border-radius: 8px;
		background: var(--ink);
		color: #fff;
	}

	.type {
		font-size: 0.75rem;
		color: #c9cdd4;
	}

	.new {
		font-size: 0.75rem;
		padding: 0 6px;
		border-radius: 4px;
		background: var(--accent-wash);
		color: var(--accent-ink);
	}

	button {
		/* 44px tap area; the negative margin keeps the chip compact. */
		width: 44px;
		height: 44px;
		margin: -6px 0;
		border: none;
		border-radius: 6px;
		background: none;
		color: #c9cdd4;
		cursor: pointer;
		font-size: 1.125rem;
	}
</style>
