<!--
	Adds a chapter anywhere in a book, or edits one: its label, its place in
	the book, or (while it's empty) deleting it. Facts belong to a chapter, not
	to a place or a number, so they stay with it whatever changes.

	When a number changes or is taken, it offers to renumber every chapter
	after it too, for when one was skipped while logging.

	To open it: give it `bind:this={editChapter}`, then call
	`editChapter.add(bookId)` or `editChapter.edit(chapter)`.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import ConfirmDialog from '#lib/entry/ConfirmDialog.svelte';
	import type { Chapter } from '#lib/entry/types.ts';
	import EditDialog from './EditDialog.svelte';
	import type { CleanupStore } from './store.svelte';

	let { store }: { store: CleanupStore } = $props();

	const uid = $props.id();
	let dialog: EditDialog;
	let confirmDelete: ConfirmDialog;
	let labelInput: HTMLInputElement;

	let id = $state<string | null>(null); // null while adding a new one
	let bookId = $state('');
	let label = $state('');
	let afterId = $state(''); // the chapter it goes after; '' = first in the book
	let placePicked = $state(false);
	let renumber = $state(false);
	let attempted = $state(false);
	let before = ''; // the form as it opened, to tell whether anything changed
	let focusId = ''; // the row to go to once the dialog closes

	// The chapters it can go after: all but itself.
	const others = $derived(store.chaptersOf(bookId).filter((c) => c.id !== id));
	const labelTaken = $derived(
		others.some((c) => c.label.trim().toLowerCase() === label.trim().toLowerCase())
	);
	// New numbers for the chapters after it, or null when that doesn't apply.
	const changes = $derived(store.renumbering(bookId, id, label, afterId));
	const error = $derived(
		!attempted
			? ''
			: !label.trim()
				? 'Enter the chapter’s label.'
				: labelTaken && !(renumber && changes)
					? 'This book already has that chapter.'
					: ''
	);
	const problems = $derived(id ? store.moveProblems(id, afterId) : { early: 0, replaces: 0 });

	const form = () => JSON.stringify([label, afterId]);

	export function add(toBookId: string) {
		id = null;
		bookId = toBookId;
		label = store.nextChapterLabel(toBookId);
		afterId = store.placeForLabel(toBookId, label);
		placePicked = false;
		void show();
	}

	export function edit(chapter: Chapter) {
		const chapters = store.chaptersOf(chapter.bookId);
		id = chapter.id;
		bookId = chapter.bookId;
		label = chapter.label;
		afterId = chapters[chapters.findIndex((c) => c.id === chapter.id) - 1]?.id ?? '';
		void show();
	}

	async function show() {
		attempted = false;
		renumber = false;
		before = form();
		focusId = '';
		dialog.open();
		await tick();
		labelInput.focus();
		labelInput.select(); // so typing replaces it
	}

	// A new numbered chapter goes where its number belongs, until a place is picked.
	function suggestPlace() {
		if (!id && !placePicked) afterId = store.placeForLabel(bookId, label);
	}

	function save() {
		attempted = true;
		if (error) {
			labelInput.focus();
			return false;
		}
		if (id) store.updateChapter(id, label, afterId, renumber);
		focusId = id ?? store.insertChapter(bookId, label, afterId, renumber);
		return true;
	}

	function remove() {
		if (!id) return;
		focusId = afterId || others[0]?.id || '';
		store.deleteChapter(id);
		dialog.close();
	}

	// Goes to the row, so it's clear where the chapter ended up.
	function focusRow() {
		if (focusId) document.getElementById(`chapter-${focusId}`)?.focus();
	}
</script>

<EditDialog
	bind:this={dialog}
	title={id ? 'Edit chapter' : 'Add chapter'}
	changed={() => form() !== before}
	onsave={save}
	onclose={focusRow}
>
	<div class="field">
		<label class="label" for={`${uid}-label`}>Number or name</label>
		<input
			id={`${uid}-label`}
			class="input"
			bind:this={labelInput}
			bind:value={label}
			oninput={suggestPlace}
			aria-invalid={!!error}
			autocomplete="off"
		/>
		{#if error}<p class="error">{error}</p>{/if}
		{#if changes}
			<label class="check">
				<input type="checkbox" bind:checked={renumber} />
				<span>
					{changes.length === 1
						? `Renumber the chapter after it: ${changes[0].from} becomes ${changes[0].to}`
						: `Renumber the ${changes.length} chapters after it: ${changes[0].from} becomes ${changes[0].to}, and so on`}
				</span>
			</label>
		{/if}
	</div>

	<div class="field">
		<label class="label" for={`${uid}-place`}>Place</label>
		<select
			id={`${uid}-place`}
			class="input"
			bind:value={afterId}
			onchange={() => (placePicked = true)}
		>
			<option value="">First in the book</option>
			{#each others as c (c.id)}
				<option value={c.id}>After {store.chapterLabel(c.id)}</option>
			{/each}
		</select>
		{#if problems.early}
			<p class="warn">
				{problems.early === 1
					? '1 fact would come before a subject it mentions first appears.'
					: `${problems.early} facts would come before a subject they mention first appears.`}
			</p>
		{/if}
		{#if problems.replaces}
			<p class="warn">
				{problems.replaces === 1
					? '1 fact would come before the fact it replaces.'
					: `${problems.replaces} facts would come before the facts they replace.`}
			</p>
		{/if}
	</div>

	{#snippet danger()}
		{#if id && store.canDeleteChapter(id)}
			<button type="button" class="button quiet delete" onclick={() => confirmDelete.open()}>
				Delete
			</button>
		{/if}
	{/snippet}
</EditDialog>

<ConfirmDialog
	bind:this={confirmDelete}
	title="Delete this chapter?"
	switchLabel="Delete chapter"
	stayLabel="Keep it"
	onswitch={remove}
>
	<p>Nothing is logged in it.</p>
</ConfirmDialog>

<style>
	p {
		margin: 0;
	}

	.warn {
		font-size: var(--text-sm);
		color: var(--warn-ink);
	}

	.check {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: var(--touch);
		cursor: pointer;
	}

	.check input {
		flex: none;
		width: 20px;
		height: 20px;
		margin: 0;
		accent-color: var(--accent);
	}

	.delete {
		margin-left: -16px;
		color: var(--danger);
	}
</style>
