<!--
	Shown instead of the forms while no book has any chapters: everything is
	logged in a chapter, so there has to be one to start. After this, chapters
	are added from the chapter bar (ChapterBar.svelte).
-->
<script lang="ts">
	import { getEntryStore } from './store.svelte';

	const store = getEntryStore();

	let bookId = $state(store.books[0]?.id ?? '');
	let label = $state('1');
	let attempted = $state(false);

	function add(event: SubmitEvent) {
		event.preventDefault();
		attempted = true;
		if (!label.trim()) return;
		store.setChapter(store.addChapter(bookId, label).id);
	}
</script>

<main class="layout">
	<div class="card">
		{#if store.books.length}
			<h1>Add your first chapter</h1>
			<form onsubmit={add} novalidate>
				<div class="field">
					<label class="label" for="first-book">Book</label>
					<select id="first-book" class="input" bind:value={bookId}>
						{#each store.books as book (book.id)}
							<option value={book.id}>{book.label}: {book.title}</option>
						{/each}
					</select>
				</div>
				<div class="field">
					<label class="label" for="first-chapter">Chapter</label>
					<input
						id="first-chapter"
						class="input"
						bind:value={label}
						aria-invalid={attempted && !label.trim()}
						autocomplete="off"
					/>
					{#if attempted && !label.trim()}<p class="error">Enter the chapter’s label.</p>{/if}
				</div>
				<button type="submit" class="button primary">Add chapter</button>
			</form>
		{:else}
			<h1>No books yet</h1>
			<p>Add a series and its books in the Supabase Table Editor, then reload this page.</p>
		{/if}
	</div>
</main>

<style>
	.layout {
		max-width: 480px;
		margin: 0 auto;
		padding: 24px 12px;
	}

	h1 {
		margin: 0 0 16px;
		font-family: var(--font-display);
		font-size: 1.25rem;
	}

	form {
		display: flex;
		flex-direction: column;
		gap: var(--gap);
	}

	p {
		margin: 0;
	}
</style>
