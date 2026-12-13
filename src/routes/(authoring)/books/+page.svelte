<!--
	Books: releases a book to readers, and lists its chapters in order. Tap a
	chapter to rename it, move it, or delete it while it's empty. "Add chapter"
	can put a new one anywhere in the book.
-->
<script lang="ts">
	import EditChapter from '#lib/cleanup/EditChapter.svelte';
	import ManageNav from '#lib/cleanup/ManageNav.svelte';
	import { inPrototype } from '#lib/cleanup/prototype.ts';
	import { getCleanupStore } from '#lib/cleanup/store.svelte.ts';
	import ConfirmDialog from '#lib/entry/ConfirmDialog.svelte';
	import type { Book } from '#lib/entry/types.ts';

	const store = getCleanupStore();

	// Starts on the book being logged.
	let bookId = $state(store.chapterId ? store.book.id : store.books[0].id);
	let editChapter: EditChapter;
	let confirm: ConfirmDialog;

	const book = $derived(store.books.find((b) => b.id === bookId)!);
	const chapters = $derived(store.chaptersOf(bookId));

	// What each chapter holds, counted once for the whole list.
	const counts = $derived.by(() => {
		const found: Record<string, { facts: number; subjects: number }> = {};
		for (const c of store.chapters) found[c.id] = { facts: 0, subjects: 0 };
		for (const f of store.facts) if (found[f.chapterId]) found[f.chapterId].facts++;
		for (const e of store.entities) {
			if (e.firstChapterId && found[e.firstChapterId]) found[e.firstChapterId].subjects++;
		}
		return found;
	});
	const factCount = $derived(chapters.reduce((sum, c) => sum + counts[c.id].facts, 0));

	// Earlier books readers couldn't see yet.
	const heldBack = $derived(
		store.books.slice(0, store.books.indexOf(book)).filter((b) => !b.isReleased)
	);

	const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

	// "Book 1, Book 2, and Book 3"
	const listed = (names: string[]) => new Intl.ListFormat('en').format(names);

	// "Book 1: [title]". A side story's label is its title already.
	const fullName = (b: Book) => (b.label === b.title ? b.title : `${b.label}: ${b.title}`);

	function contents(id: string) {
		const { facts, subjects } = counts[id];
		return [facts && plural(facts, 'fact'), subjects && plural(subjects, 'new subject')]
			.filter(Boolean)
			.join(' · ');
	}
</script>

<svelte:head>
	<title>Books · Crawl Notes</title>
</svelte:head>

<main class="layout">
	<h1 class="visually-hidden">Books</h1>
	{#if inPrototype()}<ManageNav />{/if}

	<div class="card book">
		<div class="field pick">
			<label class="label" for="book">Book</label>
			<select id="book" class="input" bind:value={bookId}>
				{#each store.books as b (b.id)}
					<option value={b.id}>{fullName(b)}</option>
				{/each}
			</select>
		</div>
		<div class="release">
			<span class="badge" class:released={book.isReleased}>
				{book.isReleased ? 'Released' : 'Not released'}
			</span>
			<button type="button" class="button" onclick={() => confirm.open()}>
				{book.isReleased ? 'Unrelease' : 'Release'}
			</button>
		</div>
	</div>

	<section aria-labelledby="chapters-title">
		<div class="section-head">
			<h2 id="chapters-title">Chapters <span class="count">{chapters.length}</span></h2>
			<button type="button" class="button" onclick={() => editChapter.add(bookId)}>
				+ Add chapter
			</button>
		</div>

		{#if chapters.length}
			<ol class="chapters">
				{#each chapters as chapter (chapter.id)}
					<li>
						<button
							type="button"
							id={`chapter-${chapter.id}`}
							class="chapter"
							aria-haspopup="dialog"
							onclick={() => editChapter.edit(chapter)}
						>
							<span class="name">{store.chapterLabel(chapter.id)}</span>
							<span class="contents">{contents(chapter.id)}</span>
							<span class="edit">Edit</span>
						</button>
					</li>
				{/each}
			</ol>
		{:else}
			<p class="empty">No chapters yet.</p>
		{/if}
	</section>
</main>

<EditChapter bind:this={editChapter} {store} />

<ConfirmDialog
	bind:this={confirm}
	title={book.isReleased ? `Unrelease ${book.label}?` : `Release ${book.label}?`}
	switchLabel={book.isReleased ? 'Unrelease' : 'Release'}
	stayLabel={book.isReleased ? 'Keep it released' : 'Not yet'}
	onswitch={() => store.setReleased(bookId, !book.isReleased)}
>
	{#if book.isReleased}
		<p>Readers will stop seeing everything from it. Your notes stay as they are.</p>
	{:else}
		<p>
			{factCount
				? `Readers who’ve read far enough will see its ${plural(factCount, 'fact')}.`
				: 'It has no facts yet.'}
			Anything you add or edit in it after this is public right away.
		</p>
		{#if heldBack.length}
			<p class="warn">
				{listed(heldBack.map((b) => b.label))}
				{heldBack.length === 1 ? 'comes earlier and isn’t' : 'come earlier and aren’t'} released, so readers
				won’t see names or facts from {heldBack.length === 1 ? 'it' : 'them'}.
			</p>
		{/if}
	{/if}
</ConfirmDialog>

<style>
	.layout {
		max-width: 880px;
		margin: 0 auto;
		padding: 24px 32px 48px;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 24px;
	}

	.book {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--gap);
	}

	.pick {
		flex: 999 1 280px;
	}

	.release {
		flex: 1 0 auto;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.badge {
		padding: 2px 8px;
		border-radius: var(--radius-sm);
		border: 1px solid var(--line-strong);
		color: var(--ink-soft);
		font-size: var(--text-sm);
	}

	.badge.released {
		border-color: var(--ok);
		background: var(--ok-wash);
		color: var(--ok);
	}

	section {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.section-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 1.125rem;
	}

	.count {
		font-family: var(--font-body);
		font-size: var(--text-sm);
		font-weight: 400;
		color: var(--ink-soft);
	}

	/* One box with lines between the rows, like the subjects on Search. */
	.chapters {
		list-style: none;
		margin: 0;
		padding: 0;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--paper);
	}

	.chapters li + li {
		border-top: 1px solid var(--line);
	}

	/* The whole row is the button, so it's easy to hit. */
	.chapter {
		display: flex;
		align-items: center;
		gap: 12px;
		width: 100%;
		min-height: 48px;
		padding: 8px 14px;
		border: none;
		border-radius: var(--radius);
		background: none;
		text-align: left;
		cursor: pointer;
	}

	.chapter:hover {
		background: var(--subtle);
	}

	.name {
		font-weight: 500;
	}

	.contents {
		flex: 1;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}

	.edit {
		font-size: var(--text-sm);
		color: var(--accent-ink);
	}

	.empty {
		margin: 0;
		color: var(--ink-soft);
	}

	.warn {
		color: var(--warn-ink);
	}

	@media (max-width: 640px) {
		.layout {
			padding: 12px 12px 32px;
			gap: 20px;
		}
	}
</style>
