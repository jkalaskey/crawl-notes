<!--
	Renames a term: a type, sub-type, Kind, name type, relationship, or tag.
	The new name shows everywhere the term is used. Typing a name another term
	already has offers to merge the two. A term nothing uses can be deleted.

	To open it: give it `bind:this={editTerm}`, then call `editTerm.open(list, term)`.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import ConfirmDialog from '#lib/entry/ConfirmDialog.svelte';
	import EditDialog from './EditDialog.svelte';
	import type { CleanupStore } from './store.svelte';
	import {
		keptBecause,
		mergeTargets,
		neededByKind,
		TERM_LISTS,
		termNamed,
		usesOf,
		type Term,
		type TermList
	} from './terms';

	type Props = {
		store: CleanupStore;
		onmerge: (list: TermList, term: Term, intoId?: string) => void;
	};
	let { store, onmerge }: Props = $props();

	const uid = $props.id();
	let dialog: EditDialog;
	let confirmDelete: ConfirmDialog;
	let nameInput: HTMLInputElement;
	let inverseInput = $state<HTMLInputElement>();

	let list = $state<TermList>('tags');
	let term = $state<Term>({ id: '', name: '' });
	let name = $state('');
	let inverse = $state('');
	let attempted = $state(false);

	const one = $derived(TERM_LISTS.find((l) => l.id === list)!.one);
	const twin = $derived(termNamed(store, list, term, name));
	const targets = $derived(mergeTargets(store, list, term));
	const changed = $derived(name !== term.name || inverse !== (term.inverseName ?? ''));
	const unused = $derived(!usesOf(store, list).counts.get(term.id));
	const kept = $derived(keptBecause(store, list, term.id));
	const needed = $derived(unused ? neededByKind(store, list, term.id) : null);

	export async function open(inList: TermList, which: Term) {
		list = inList;
		term = which;
		name = which.name;
		inverse = which.inverseName ?? '';
		attempted = false;
		dialog.open();
		await tick();
		nameInput.focus();
	}

	function save() {
		attempted = true;
		if (!name.trim() || twin) {
			nameInput.focus();
			return false;
		}
		if (term.inverseName && !inverse.trim()) {
			inverseInput?.focus();
			return false;
		}
		store.renameTerm(list, term.id, name, inverse);
		return true;
	}

	function merge(intoId?: string) {
		dialog.close();
		onmerge(list, term, intoId);
	}

	function remove() {
		dialog.close();
		store.deleteTerm(list, term.id);
	}
</script>

<EditDialog bind:this={dialog} title={`Edit ${one}`} changed={() => changed} onsave={save}>
	<div class="field">
		<label class="label" for={`${uid}-name`}>Name</label>
		<input
			id={`${uid}-name`}
			class="input"
			bind:this={nameInput}
			bind:value={name}
			aria-invalid={attempted && (!name.trim() || !!twin)}
			aria-describedby={`${uid}-check`}
			autocomplete="off"
		/>
		<div id={`${uid}-check`} class="check" aria-live="polite">
			{#if twin}
				<p class="error">There’s already a {one} called {twin.name}.</p>
				{#if targets.some((t) => t.id === twin.id)}
					<button type="button" class="button" onclick={() => merge(twin.id)}>
						Merge into {twin.name}
					</button>
				{/if}
			{:else if attempted && !name.trim()}
				<p class="error">Enter a name.</p>
			{/if}
		</div>
	</div>

	{#if term.inverseName}
		<div class="field">
			<label class="label" for={`${uid}-inverse`}>From the other side</label>
			<input
				id={`${uid}-inverse`}
				class="input"
				bind:this={inverseInput}
				bind:value={inverse}
				aria-invalid={attempted && !inverse.trim()}
				autocomplete="off"
			/>
			{#if attempted && !inverse.trim()}<p class="error">Enter how it reads the other way.</p>{/if}
		</div>
	{/if}

	{#if kept}
		<p class="hint">{kept} It can be renamed, but not merged or deleted.</p>
	{:else if needed}
		<p class="hint">{needed} It can be renamed or merged, but not deleted.</p>
	{/if}

	{#snippet danger()}
		<div class="more">
			{#if targets.length}
				<!-- Off while there are changes, so they aren't lost without asking. -->
				<button type="button" class="button quiet" disabled={changed} onclick={() => merge()}>
					Merge
				</button>
			{/if}
			{#if unused && !kept && !needed}
				<button type="button" class="button quiet delete" onclick={() => confirmDelete.open()}>
					Delete
				</button>
			{/if}
		</div>
	{/snippet}
</EditDialog>

<ConfirmDialog
	bind:this={confirmDelete}
	title={`Delete this ${one}?`}
	switchLabel={`Delete ${one}`}
	stayLabel="Keep it"
	onswitch={remove}
>
	<p>Nothing uses {term.name}.</p>
</ConfirmDialog>

<style>
	p {
		margin: 0;
	}

	.check {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 8px;
	}

	.more {
		display: flex;
		margin-left: -12px;
	}

	.more .button {
		padding: 0 12px;
	}

	.delete {
		color: var(--danger);
	}
</style>
