<!--
	A list of every chapter, grouped by book. For moving something that's
	already saved; the chapter bar sets where new things go.
-->
<script lang="ts">
	import type { CleanupStore } from './store.svelte';

	type Props = { store: CleanupStore; id: string; value: string };

	let { store, id, value = $bindable() }: Props = $props();
</script>

<select {id} class="input" bind:value>
	{#each store.books as book (book.id)}
		{#if store.chaptersOf(book.id).length}
			<optgroup label={`${book.label}: ${book.title}`}>
				{#each store.chaptersOf(book.id) as chapter (chapter.id)}
					<!-- The book is in the name, so it still shows once the list closes. -->
					<option value={chapter.id}>{store.chapterName(chapter.id)}</option>
				{/each}
			</optgroup>
		{/if}
	{/each}
</select>
