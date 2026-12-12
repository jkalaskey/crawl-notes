<!--
	The book and chapter new facts and subjects go into, at the top of the
	Log facts and New subject forms. It's remembered, so it only changes when
	moving on.

	New chapters are added here while reading: "+ Chapter 13" appears on a
	book's last chapter, and the chapter picker can add one with any label
	("Interlude 2"). Either way the chapter goes at the end of the book.
	The picker can also remove a book's last chapter while it's empty, to
	undo adding one by mistake.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import { getEntryStore } from './store.svelte';

	const store = getEntryStore();

	let dialog: HTMLDialogElement;
	let pickBookId = $state('');

	// The picker's "New chapter" field.
	let newLabel = $state('');
	let addAttempted = $state(false);
	const addError = $derived(
		!addAttempted
			? ''
			: !newLabel.trim()
				? 'Enter the chapter’s label.'
				: store.chapterLabelTaken(pickBookId, newLabel)
					? 'This book already has that chapter.'
					: ''
	);

	// The "Switch chapters?" warning, and the chapter it would switch to.
	let confirm: HTMLDialogElement;
	let stayButton: HTMLButtonElement;
	let pendingChapterId = $state<string | null>(null);

	const ordered = $derived(store.orderedChapters);
	const index = $derived(ordered.findIndex((c) => c.id === store.chapterId));
	const pickChapters = $derived(store.chaptersOf(pickBookId));
	const removable = $derived(store.removableChapter(pickBookId));
	let newChapterInput: HTMLInputElement;

	// On a book's last chapter, the next chapter is usually one to add.
	const atBookEnd = $derived(store.chaptersOf(store.book.id).at(-1)?.id === store.chapterId);
	const nextLabel = $derived(store.nextChapterLabel(store.book.id));
	const nextLabelFree = $derived(!store.chapterLabelTaken(store.book.id, nextLabel));

	// "Chapter 5" within the current book, "Book 2 · Chapter 1" outside it.
	function shortName(id: string) {
		const chapter = store.chapters.find((c) => c.id === id)!;
		return chapter.bookId === store.book.id ? store.chapterLabel(id) : store.chapterName(id);
	}

	// Every chapter change comes through here. With a fact under way, ask first.
	function goTo(id: string | undefined) {
		if (!id || id === store.chapterId) return;
		if (!store.factInProgress) {
			store.setChapter(id);
			return;
		}
		pendingChapterId = id;
		confirm.showModal();
		// Staying is the safe choice, so Enter or Space picks it.
		stayButton.focus();
	}

	function switchChapter() {
		if (pendingChapterId) store.setChapter(pendingChapterId);
		confirm.close();
	}

	function addNext() {
		goTo(store.addChapter(store.book.id, nextLabel).id);
	}

	function openPicker() {
		pickBookId = store.book.id;
		resetNewLabel();
		dialog.showModal();
	}

	// Suggests the next chapter of the book picked (passed in on a book change,
	// since the select's binding may not have updated yet).
	function resetNewLabel(bookId = pickBookId) {
		newLabel = store.nextChapterLabel(bookId);
		addAttempted = false;
	}

	function choose(id: string) {
		dialog.close();
		goTo(id);
	}

	async function removeLast() {
		if (!removable) return;
		store.removeChapter(removable.id);
		resetNewLabel();
		// If the button went away (the new last chapter isn't empty), focus
		// would be lost, so move it to the New chapter field.
		await tick();
		if (!dialog.contains(document.activeElement)) newChapterInput.focus();
	}

	function addFromPicker(event: SubmitEvent) {
		event.preventDefault();
		addAttempted = true;
		if (addError) return;
		choose(store.addChapter(pickBookId, newLabel).id);
	}
</script>

<div class="bar">
	<div class="position" role="group" aria-label="Book and chapter">
		<button
			type="button"
			class="step"
			aria-label="Previous chapter"
			disabled={index <= 0}
			onclick={() => goTo(ordered[index - 1]?.id)}
		>
			‹
		</button>
		<button type="button" class="current" onclick={openPicker} aria-haspopup="dialog">
			<span class="book">{store.book.label}</span>
			<span class="chapter">{store.chapterLabel(store.chapterId)}</span>
		</button>
		<button
			type="button"
			class="step"
			aria-label="Next chapter"
			disabled={index >= ordered.length - 1}
			onclick={() => goTo(ordered[index + 1]?.id)}
		>
			›
		</button>
	</div>

	<span class="badge" class:released={store.book.isReleased}>
		{store.book.isReleased ? 'Released' : 'Not released'}
	</span>

	{#if atBookEnd && nextLabelFree}
		<button type="button" class="button add-next" onclick={addNext}>
			+ Chapter {nextLabel}
		</button>
	{/if}
</div>

<dialog bind:this={dialog} aria-labelledby="picker-title" class="picker">
	<div class="picker-head">
		<h2 id="picker-title">Go to chapter</h2>
		<button type="button" class="button quiet" onclick={() => dialog.close()}>Close</button>
	</div>

	<div class="field">
		<label class="label" for="pick-book">Book</label>
		<select
			id="pick-book"
			class="input"
			bind:value={pickBookId}
			onchange={(e) => resetNewLabel(e.currentTarget.value)}
		>
			{#each store.books as book (book.id)}
				<option value={book.id}>
					{book.label}: {book.title}{book.isReleased ? '' : ' (not released)'}
				</option>
			{/each}
		</select>
	</div>

	{#if pickChapters.length}
		<ul class="chapter-grid" aria-label="Chapters">
			{#each pickChapters as c (c.id)}
				<li>
					<button
						type="button"
						class="chapter-button"
						class:wide={!/^\d+$/.test(c.label)}
						aria-current={c.id === store.chapterId ? 'true' : undefined}
						onclick={() => choose(c.id)}
					>
						{c.label}
					</button>
				</li>
			{/each}
		</ul>
	{/if}

	{#if removable}
		<button type="button" class="button quiet remove" onclick={removeLast}>
			Remove {store.chapterLabel(removable.id)}
		</button>
	{/if}

	<!-- Its own form, so Enter adds the chapter. -->
	<form class="add-chapter" onsubmit={addFromPicker} novalidate>
		<div class="field">
			<label class="label" for="new-chapter">New chapter</label>
			<div class="add-row">
				<input
					id="new-chapter"
					class="input"
					bind:this={newChapterInput}
					bind:value={newLabel}
					aria-invalid={!!addError}
					aria-describedby="new-chapter-error"
					autocomplete="off"
				/>
				<button type="submit" class="button">Add chapter</button>
			</div>
			<div id="new-chapter-error">
				{#if addError}<p class="error">{addError}</p>{/if}
			</div>
		</div>
	</form>
</dialog>

<!-- Asks before changing the chapter while a fact is under way. Escape stays. -->
<dialog
	bind:this={confirm}
	aria-labelledby="confirm-title"
	class="picker confirm"
	onclose={() => (pendingChapterId = null)}
>
	<h2 id="confirm-title">Switch chapters?</h2>
	{#if pendingChapterId}
		<p>
			You’ve started a fact in {shortName(store.chapterId)}. If you switch, it will save to
			{shortName(pendingChapterId)} instead.
		</p>
	{/if}
	<div class="confirm-actions">
		<button type="button" class="button" onclick={switchChapter}>
			Switch to {pendingChapterId ? shortName(pendingChapterId) : ''}
		</button>
		<button
			type="button"
			class="button primary"
			bind:this={stayButton}
			onclick={() => confirm.close()}
		>
			Stay on {shortName(store.chapterId)}
		</button>
	</div>
</dialog>

<style>
	.bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
	}

	.position {
		display: flex;
		align-items: center;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper);
	}

	.step {
		width: var(--touch);
		height: var(--touch);
		border: none;
		background: none;
		font-size: 1.25rem;
		cursor: pointer;
	}

	.step:disabled {
		color: var(--line-strong);
		cursor: default;
	}

	.current {
		display: flex;
		align-items: baseline;
		gap: 8px;
		min-height: var(--touch);
		padding: 0 8px;
		border: none;
		background: none;
		cursor: pointer;
		white-space: nowrap;
		font-family: var(--font-display);
	}

	.book {
		color: var(--ink-soft);
		font-size: var(--text-sm);
	}

	.chapter {
		font-weight: 600;
		font-size: 1.0625rem;
	}

	.badge {
		padding: 2px 8px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-strong);
		background: var(--paper);
		color: var(--ink-soft);
		font-size: var(--text-sm);
	}

	.badge.released {
		border-color: var(--ok);
		background: var(--ok-wash);
		color: var(--ok);
	}

	/* Sits at the far end of the row, away from the chapter arrows. */
	.add-next {
		margin-left: auto;
	}

	/* Chapter picker: a sheet from the bottom on phones, centered on desktop. */
	.picker {
		width: min(480px, 100vw - 32px);
		box-sizing: border-box;
		padding: 20px;
		border: none;
		border-radius: var(--radius-lg);
		color: var(--ink);
	}

	.picker::backdrop {
		background: rgb(21 23 28 / 0.5);
	}

	.picker-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 12px;
	}

	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 1.125rem;
	}

	.chapter-grid {
		list-style: none;
		margin: 16px 0 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(var(--touch), 1fr));
		gap: 8px;
	}

	.chapter-button {
		width: 100%;
		min-height: var(--touch);
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper);
		cursor: pointer;
	}

	.chapter-grid li:has(.wide) {
		grid-column: span 3;
	}

	.chapter-button[aria-current='true'] {
		border-color: var(--ink);
		background: var(--ink);
		color: #fff;
	}

	/* Beats the shared quiet button's color. */
	.button.remove {
		margin-top: 12px;
		color: var(--danger);
	}

	.add-chapter {
		margin-top: 20px;
		padding-top: 16px;
		border-top: 1px solid var(--line);
	}

	.add-chapter p {
		margin: 0;
	}

	.add-row {
		display: flex;
		gap: 8px;
	}

	.confirm p {
		margin: 8px 0 20px;
	}

	/* Stay (the safe choice) sits on the right, where the eye ends. */
	.confirm-actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 8px;
	}

	@media (max-width: 640px) {
		.picker {
			width: 100vw;
			max-width: none;
			margin: auto 0 0;
			border-radius: var(--radius-lg) var(--radius-lg) 0 0;
			padding-bottom: calc(20px + env(safe-area-inset-bottom));
		}

		/* Full-width buttons in thumb reach, Stay on top. */
		.confirm-actions {
			flex-direction: column-reverse;
		}

		.confirm-actions .button {
			min-height: 52px;
		}
	}
</style>
