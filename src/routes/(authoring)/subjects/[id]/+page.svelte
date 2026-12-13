<!--
	A subject's page: what it is, its names, and every fact that involves it,
	in story order. "About" facts have it as their subject; "Mentions" point at
	it from another subject's fact ("gains [Item A]").
-->
<script lang="ts">
	import { page } from '$app/state';
	import EditFact from '#lib/cleanup/EditFact.svelte';
	import EditSubject from '#lib/cleanup/EditSubject.svelte';
	import FactCard from '#lib/cleanup/FactCard.svelte';
	import MergeSubjects from '#lib/cleanup/MergeSubjects.svelte';
	import { inPrototype } from '#lib/cleanup/prototype.ts';
	import { getCleanupStore } from '#lib/cleanup/store.svelte.ts';
	import type { Fact } from '#lib/entry/types.ts';

	const store = getCleanupStore();

	let editFact: EditFact;
	let editSubject = $state<EditSubject>();
	let mergeSubjects = $state<MergeSubjects>();

	const entity = $derived(store.entity(page.params.id ?? null));
	const names = $derived(entity ? store.namesOf(entity.id) : []);

	// The filters. Another subject's page starts with them cleared.
	let show = $state<'all' | 'about' | 'mentions'>('all');
	let kindId = $state('');
	$effect(() => {
		void page.params.id; // runs again when this changes
		show = 'all';
		kindId = '';
	});

	const about = $derived(store.facts.filter((f) => f.entityId === entity?.id));
	const mentions = $derived(store.facts.filter((f) => f.relatedEntityId === entity?.id));
	const involved = $derived([...about, ...mentions]);
	const kinds = $derived(store.kinds.filter((k) => involved.some((f) => f.kindId === k.id)));

	// The facts to show, gathered under their chapters in story order.
	const timeline = $derived.by(() => {
		const list = show === 'about' ? about : show === 'mentions' ? mentions : involved;
		const chapters: { chapterId: string; facts: Fact[] }[] = [];
		for (const fact of store.sortFacts(list.filter((f) => !kindId || f.kindId === kindId))) {
			if (chapters.at(-1)?.chapterId !== fact.chapterId) {
				chapters.push({ chapterId: fact.chapterId, facts: [] });
			}
			chapters.at(-1)!.facts.push(fact);
		}
		return chapters;
	});

	const filters = $derived([
		{ value: 'all', label: 'All', count: involved.length },
		{ value: 'about', label: 'About', count: about.length },
		{ value: 'mentions', label: 'Mentions', count: mentions.length }
	]);
</script>

<svelte:head>
	<title>{entity?.name ?? 'Subject'} · Crawl Notes</title>
</svelte:head>

<main class="layout">
	<a class="back" href="/search">‹ Search</a>

	{#if !entity}
		<p>This subject doesn’t exist.</p>
	{:else}
		<div class="card">
			<div class="title-row">
				<div class="title">
					<h1>{entity.name}</h1>
					<span class="chip">{store.typeLabel(entity)}</span>
				</div>
				{#if !store.neverSaved(entity.id)}
					<div class="buttons">
						{#if inPrototype()}
							<button type="button" class="button" onclick={() => mergeSubjects?.open()}>
								Merge
							</button>
						{/if}
						<button type="button" class="button" onclick={() => editSubject?.open()}>Edit</button>
					</div>
				{/if}
			</div>

			<dl>
				{#if entity.firstChapterId}
					<div>
						<dt>First appears</dt>
						<dd>{store.chapterName(entity.firstChapterId)}</dd>
					</div>
				{/if}
				{#if names.length > 1}
					<div>
						<dt>Names</dt>
						{#each names as n (n.id)}
							<dd>
								{n.name}
								<span class="soft">
									{store.nameTypes.find((t) => t.id === n.nameTypeId)?.name} · {store.chapterName(
										n.chapterId
									)}
								</span>
							</dd>
						{/each}
					</div>
				{/if}
				{#if entity.internalName}
					<div>
						<dt>Private label</dt>
						<dd>{entity.internalName}</dd>
					</div>
				{/if}
				{#if entity.notes}
					<div>
						<dt>Private notes</dt>
						<dd class="notes">{entity.notes}</dd>
					</div>
				{/if}
			</dl>
		</div>

		{#if involved.length}
			<div class="filters">
				<fieldset>
					<legend class="visually-hidden">Show facts</legend>
					{#each filters as f (f.value)}
						<label class="filter">
							<input type="radio" name="show" value={f.value} bind:group={show} />
							<span>{f.label} <small>{f.count}</small></span>
						</label>
					{/each}
				</fieldset>
				<select class="input" aria-label="Kind" bind:value={kindId}>
					<option value="">All Kinds</option>
					{#each kinds as k (k.id)}<option value={k.id}>{k.name}</option>{/each}
				</select>
			</div>
		{/if}

		<div class="timeline">
			{#each timeline as chapter (chapter.chapterId)}
				<section aria-labelledby={`chapter-${chapter.chapterId}`}>
					<h2 id={`chapter-${chapter.chapterId}`}>{store.chapterName(chapter.chapterId)}</h2>
					<ul>
						{#each chapter.facts as fact (fact.id)}
							<li>
								<FactCard {store} {fact} pageId={entity.id} onedit={(f) => editFact.open(f)} />
							</li>
						{/each}
					</ul>
				</section>
			{:else}
				<p class="soft">{involved.length ? 'No facts match.' : 'No facts yet.'}</p>
			{/each}
		</div>

		<EditSubject bind:this={editSubject} {store} {entity} />
		<MergeSubjects bind:this={mergeSubjects} {store} {entity} onedit={(f) => editFact.open(f)} />
	{/if}
</main>

<EditFact bind:this={editFact} {store} />

<style>
	.layout {
		max-width: 880px;
		margin: 0 auto;
		padding: 12px 32px 48px;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.back {
		align-self: flex-start;
		display: inline-flex;
		align-items: center;
		min-height: var(--touch);
		color: var(--accent-ink);
		text-decoration: none;
	}

	.title-row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
	}

	.title {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 12px;
		min-height: var(--touch);
		min-width: 0;
	}

	.buttons {
		display: flex;
		gap: 8px;
	}

	h1 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 1.5rem;
		line-height: 1.2;
		overflow-wrap: anywhere;
	}

	/* As many side by side as fit. */
	dl {
		display: flex;
		flex-wrap: wrap;
		gap: 14px 40px;
		margin: 14px 0 0;
	}

	dt {
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}

	dd {
		margin: 0;
	}

	.notes {
		white-space: pre-line; /* keeps the line breaks typed into the notes */
	}

	.soft {
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}

	.filters {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px 16px;
	}

	.filters .input {
		width: auto;
		min-width: 180px;
	}

	fieldset {
		display: flex;
		gap: 8px;
		margin: 0;
		padding: 0;
		border: none;
	}

	/* Radio buttons drawn as chips, like the types on New subject. */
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
		gap: 6px;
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

	.timeline {
		display: flex;
		flex-direction: column;
		gap: 24px;
	}

	/* A line down the left of each chapter's facts. */
	section {
		padding-left: 20px;
		border-left: 2px solid var(--line-strong);
	}

	h2 {
		position: relative;
		margin: 0 0 10px;
		font-family: var(--font-display);
		font-size: 1rem;
	}

	/* The dot on the line, next to each chapter. */
	h2::before {
		content: '';
		position: absolute;
		left: -26px;
		top: 0.4em;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--ink);
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	p {
		margin: 0;
	}

	@media (max-width: 640px) {
		.layout {
			padding: 4px 12px 32px;
		}

		section {
			padding-left: 14px;
		}

		h2::before {
			left: -20px;
		}

		.filters .input {
			width: 100%;
		}
	}
</style>
