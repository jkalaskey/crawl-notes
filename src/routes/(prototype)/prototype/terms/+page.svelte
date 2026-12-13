<!--
	Terms: the vocabulary facts are filed with, one list at a time, and how
	much each term is used. Tap one to rename it, merge it into another, or
	delete it while nothing uses it. New ones are added from the forms.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import EditTerm from '#lib/cleanup/EditTerm.svelte';
	import ManageNav from '#lib/cleanup/ManageNav.svelte';
	import MergeTerm from '#lib/cleanup/MergeTerm.svelte';
	import { getCleanupStore } from '#lib/cleanup/store.svelte.ts';
	import { plural, TERM_LISTS, termsOf, usesOf, type TermList } from '#lib/cleanup/terms.ts';

	const store = getCleanupStore();

	let list = $state<TermList>('types');
	let editTerm: EditTerm;
	let mergeTerm: MergeTerm;

	const terms = $derived(termsOf(store, list));
	const uses = $derived(usesOf(store, list));

	// After a merge, go to the one that's left.
	async function focusTerm(id: string) {
		await tick();
		document.getElementById(`term-${id}`)?.focus();
	}
</script>

<svelte:head>
	<title>Terms · Crawl Notes</title>
</svelte:head>

<main class="layout">
	<h1 class="visually-hidden">Terms</h1>
	<ManageNav />

	<fieldset>
		<legend class="visually-hidden">List</legend>
		{#each TERM_LISTS as l (l.id)}
			<label class="filter">
				<input type="radio" name="list" value={l.id} bind:group={list} />
				<span>{l.label}</span>
			</label>
		{/each}
	</fieldset>

	{#if terms.length}
		<ul>
			{#each terms as term (term.id)}
				{@const count = uses.counts.get(term.id) ?? 0}
				<li>
					<button
						type="button"
						id={`term-${term.id}`}
						class="term"
						aria-haspopup="dialog"
						onclick={() => editTerm.open(list, term)}
					>
						<span class="text">
							<span class="name">{term.name}</span>
							<span class="soft">
								{[
									term.typeId && store.typeName(term.typeId),
									term.inverseName,
									count ? plural(count, uses.one) : 'Not used'
								]
									.filter(Boolean)
									.join(' · ')}
							</span>
						</span>
						<span class="edit">Edit</span>
					</button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="soft">None yet.</p>
	{/if}
</main>

<EditTerm
	bind:this={editTerm}
	{store}
	onmerge={(inList, term, intoId) => mergeTerm.open(inList, term, intoId)}
/>
<MergeTerm bind:this={mergeTerm} {store} onmerged={focusTerm} />

<style>
	.layout {
		max-width: 880px;
		margin: 0 auto;
		padding: 12px 32px 48px;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	fieldset {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin: 0;
		padding: 0;
		border: none;
	}

	/* Radio buttons drawn as chips, like the filters on a subject's page. */
	.filter {
		position: relative;
	}

	.filter input {
		position: absolute;
		inset: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.filter span {
		display: flex;
		align-items: center;
		min-height: var(--touch);
		box-sizing: border-box;
		padding: 0 14px;
		border: 1px solid var(--line-strong);
		border-radius: 999px;
		background: var(--paper);
	}

	.filter input:checked + span {
		border-color: var(--ink);
		background: var(--ink);
		color: #fff;
	}

	.filter input:focus-visible + span {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	/* One box with lines between the rows, like the chapters on Books. */
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--paper);
	}

	li + li {
		border-top: 1px solid var(--line);
	}

	.term {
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

	.term:hover {
		background: var(--subtle);
	}

	/* The name and its details share a line when they fit. */
	.text {
		flex: 1;
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 12px;
		min-width: 0;
	}

	.name {
		font-weight: 500;
		overflow-wrap: anywhere;
	}

	.soft {
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}

	.edit {
		font-size: var(--text-sm);
		color: var(--accent-ink);
	}

	p {
		margin: 0;
	}

	@media (max-width: 640px) {
		.layout {
			padding: 4px 12px 32px;
			gap: 16px;
		}
	}
</style>
