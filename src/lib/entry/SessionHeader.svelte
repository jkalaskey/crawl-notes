<!--
	The sticky header: which book and chapter new facts go into, whether that
	book is released, and whether every fact has reached the database.
	The book and chapter are remembered, so they're only changed when moving on.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { getEntryStore } from './store.svelte';

	const store = getEntryStore();

	const screens = [
		{ href: '/entry', label: 'Log facts' },
		{ href: '/subjects/new', label: 'New subject' }
	];

	let dialog: HTMLDialogElement;
	let pickBookId = $state('');

	const ordered = $derived(store.orderedChapters);
	const index = $derived(ordered.findIndex((c) => c.id === store.chapterId));
	const chapterLabel = $derived(
		/^\d+$/.test(store.chapter.label) ? `Chapter ${store.chapter.label}` : store.chapter.label
	);
	const pickChapters = $derived(store.chapters.filter((c) => c.bookId === pickBookId));

	function openPicker() {
		pickBookId = store.book.id;
		dialog.showModal();
	}

	function choose(id: string) {
		store.setChapter(id);
		dialog.close();
	}
</script>

<header class="header">
	<div class="inner">
		<div class="brand">
			<span class="logo" aria-hidden="true">CN</span>
			<span class="name">Crawl Notes</span>
		</div>

		<nav aria-label="Authoring screens">
			{#each screens as screen (screen.href)}
				<a href={screen.href} aria-current={page.url.pathname === screen.href ? 'page' : undefined}>
					{screen.label}
				</a>
			{/each}
		</nav>

		<div class="position" role="group" aria-label="Book and chapter for new facts">
			<button
				type="button"
				class="step"
				aria-label="Previous chapter"
				disabled={index <= 0}
				onclick={() => store.stepChapter(-1)}
			>
				‹
			</button>
			<button type="button" class="current" onclick={openPicker} aria-haspopup="dialog">
				<span class="book">{store.book.label}</span>
				<span class="chapter">{chapterLabel}</span>
			</button>
			<button
				type="button"
				class="step"
				aria-label="Next chapter"
				disabled={index >= ordered.length - 1}
				onclick={() => store.stepChapter(1)}
			>
				›
			</button>
		</div>

		<div class="status">
			<span class="badge" class:released={store.book.isReleased}>
				{store.book.isReleased ? 'Released' : 'Not released'}
			</span>
			<span class="sync" class:pending={store.unsyncedCount > 0} role="status">
				{#if store.unsyncedCount > 0}
					<span class="dot" aria-hidden="true"></span>
					{store.unsyncedCount} not synced{store.offline ? ' · retrying' : ''}
				{:else}
					All saved
				{/if}
			</span>
		</div>
	</div>
</header>

<dialog bind:this={dialog} aria-labelledby="picker-title" class="picker">
	<div class="picker-head">
		<h2 id="picker-title">Go to chapter</h2>
		<button type="button" class="button quiet" onclick={() => dialog.close()}>Close</button>
	</div>

	<div class="field">
		<label class="label" for="pick-book">Book</label>
		<select id="pick-book" class="input" bind:value={pickBookId}>
			{#each store.books as book (book.id)}
				<option value={book.id}>
					{book.label}: {book.title}{book.isReleased ? '' : ' (not released)'}
				</option>
			{/each}
		</select>
	</div>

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
</dialog>

<style>
	.header {
		position: sticky;
		top: 0;
		z-index: 30;
		background: var(--night);
		color: #fff;
	}

	.inner {
		max-width: 1280px;
		margin: 0 auto;
		padding: 10px 32px;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px 16px;
	}

	.brand {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.logo {
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		border-radius: 8px;
		background: var(--accent);
		font-family: var(--font-display);
		font-weight: 600;
	}

	.name {
		font-family: var(--font-display);
		font-weight: 600;
		font-size: 1.125rem;
	}

	nav {
		display: flex;
		gap: 4px;
	}

	nav a {
		display: flex;
		align-items: center;
		min-height: var(--touch);
		padding: 0 12px;
		border-radius: var(--radius);
		color: var(--ink-faint);
		text-decoration: none;
	}

	nav a:hover {
		color: #fff;
	}

	nav a[aria-current='page'] {
		background: var(--night-raised);
		color: #fff;
		font-weight: 500;
	}

	.position {
		display: flex;
		align-items: center;
		border: 1px solid var(--night-line);
		border-radius: var(--radius);
		background: var(--night-raised);
	}

	.step {
		width: var(--touch);
		height: var(--touch);
		border: none;
		background: none;
		color: #fff;
		font-size: 1.25rem;
		cursor: pointer;
	}

	.step:disabled {
		color: var(--night-line);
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
		color: #fff;
		cursor: pointer;
		white-space: nowrap;
		font-family: var(--font-display);
	}

	.book {
		color: var(--ink-faint);
		font-size: var(--text-sm);
	}

	.chapter {
		font-weight: 500;
		font-size: 1rem;
	}

	.status {
		display: flex;
		align-items: center;
		gap: 12px;
		font-size: var(--text-sm);
	}

	.badge {
		padding: 2px 8px;
		border-radius: var(--radius-sm);
		background: var(--night-raised);
		border: 1px solid var(--night-line);
		color: var(--ink-faint);
	}

	.badge.released {
		border-color: #2f7a6f;
		color: #8ee0d2;
	}

	.sync {
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--ink-faint);
	}

	.sync.pending {
		color: #fcd58b;
	}

	.dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: currentColor;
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

	@media (max-width: 640px) {
		.inner {
			padding: 8px 12px;
		}

		.name {
			display: none;
		}

		.status {
			width: 100%;
			justify-content: space-between;
		}

		.picker {
			width: 100vw;
			max-width: none;
			margin: auto 0 0;
			border-radius: var(--radius-lg) var(--radius-lg) 0 0;
			padding-bottom: calc(20px + env(safe-area-inset-bottom));
		}
	}
</style>
