<!--
	Search: finds subjects and facts by any words typed. Before anything is
	typed it lists every subject, most recently used first.

	What's typed lives in the store, so it's still here after a visit to a
	subject's page.
-->
<script lang="ts">
	import EditFact from '#lib/cleanup/EditFact.svelte';
	import FactCard from '#lib/cleanup/FactCard.svelte';
	import Highlight from '#lib/cleanup/Highlight.svelte';
	import { closeNames, matches, searchWords } from '#lib/cleanup/search.ts';
	import { getCleanupStore } from '#lib/cleanup/store.svelte.ts';
	import type { Entity } from '#lib/entry/types.ts';

	const store = getCleanupStore();

	// How many to list at first, and how many more each "Show more" adds.
	const PAGE = 20;
	let subjectLimit = $state(PAGE);
	let factLimit = $state(PAGE);

	let editFact: EditFact;

	const words = $derived(searchWords(store.search.query));
	const ofType = (entity: Entity | null) =>
		!store.search.typeId || entity?.typeId === store.search.typeId;

	// Other names a subject goes by, besides the one shown.
	const otherNames = (entity: Entity) =>
		store
			.namesOf(entity.id)
			.map((n) => n.name)
			.filter((name) => name !== entity.name);

	// What each subject and fact can be found by. Worked out once, then again
	// only when something changes, so typing stays fast.
	const subjectTexts = $derived(
		store.recentEntities.map((entity) => ({
			entity,
			names: [entity.name, ...otherNames(entity)].join(' '),
			text: [
				entity.name,
				...otherNames(entity),
				store.typeLabel(entity),
				entity.internalName,
				entity.notes
			].join(' ')
		}))
	);
	const factTexts = $derived(
		store.sortFacts(store.facts).map((fact) => ({
			fact,
			text: [
				store.entity(fact.entityId)?.name,
				store.kind(fact.kindId)?.name,
				store.factSentence(fact),
				...fact.tagIds.map((id) => store.tags.find((t) => t.id === id)?.name)
			].join(' ')
		}))
	);

	// Matches on a name come before matches on a type or a note.
	const subjects = $derived.by(() => {
		const found = subjectTexts.filter((s) => ofType(s.entity) && matches(words, s.text));
		const byName = found.filter((s) => matches(words, s.names));
		return [...byName, ...found.filter((s) => !byName.includes(s))].map((s) => s.entity);
	});
	const facts = $derived(
		words.length
			? factTexts
					.filter((f) => ofType(store.entity(f.fact.entityId)) && matches(words, f.text))
					.map((f) => f.fact)
			: []
	);

	// For misspellings: names close to what's typed, when no subject matches.
	const suggestions = $derived(
		words.length && !subjects.length
			? closeNames(store.search.query, store.entities.filter(ofType)).slice(0, 3)
			: []
	);

	// A new search starts from the top of its results.
	function startOver() {
		subjectLimit = PAGE;
		factLimit = PAGE;
	}
</script>

<svelte:head>
	<title>Search · Crawl Notes</title>
</svelte:head>

<main class="layout">
	<h1 class="visually-hidden">Search</h1>

	<div class="card filters">
		<div class="field query">
			<label class="label" for="search">Search</label>
			<input
				id="search"
				class="input"
				type="search"
				placeholder="A name, or words from a fact"
				autocomplete="off"
				bind:value={store.search.query}
				oninput={startOver}
			/>
		</div>
		<div class="field type">
			<label class="label" for="type">Subject type</label>
			<select id="type" class="input" bind:value={store.search.typeId} onchange={startOver}>
				<option value="">All types</option>
				{#each store.entityTypes as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
			</select>
		</div>
	</div>

	{#if suggestions.length}
		<p class="suggestions">
			Did you mean
			{#each suggestions as s, i (s.id)}{i ? ', ' : ''}<a href={`/subjects/${s.id}`}>
					{s.name}
				</a>{/each}?
		</p>
	{/if}

	{#if subjects.length}
		<section aria-labelledby="subjects-title">
			<h2 id="subjects-title">Subjects <span class="count">{subjects.length}</span></h2>
			<ul class="subjects">
				{#each subjects.slice(0, subjectLimit) as entity (entity.id)}
					{@const others = otherNames(entity)}
					<li>
						<a class="subject" href={`/subjects/${entity.id}`}>
							<span class="name"><Highlight text={entity.name} {words} /></span>
							<span class="chip">{store.typeLabel(entity)}</span>
							{#if entity.internalName}
								<span class="soft"><Highlight text={entity.internalName} {words} /></span>
							{/if}
							{#if others.length}
								<span class="soft">Also <Highlight text={others.join(', ')} {words} /></span>
							{/if}
							<!-- Notes only show when they're why it matched. -->
							{#if entity.notes && words.some((w) => matches([w], entity.notes!))}
								<span class="soft note"><Highlight text={entity.notes} {words} /></span>
							{/if}
						</a>
					</li>
				{/each}
			</ul>
			{#if subjects.length > subjectLimit}
				<button type="button" class="button" onclick={() => (subjectLimit += PAGE)}>
					Show more subjects
				</button>
			{/if}
		</section>
	{/if}

	{#if facts.length}
		<section aria-labelledby="facts-title">
			<h2 id="facts-title">Facts <span class="count">{facts.length}</span></h2>
			<ul>
				{#each facts.slice(0, factLimit) as fact (fact.id)}
					<li>
						<FactCard {store} {fact} {words} showChapter onedit={(f) => editFact.open(f)} />
					</li>
				{/each}
			</ul>
			{#if facts.length > factLimit}
				<button type="button" class="button" onclick={() => (factLimit += PAGE)}>
					Show more facts
				</button>
			{/if}
		</section>
	{/if}

	{#if !subjects.length && !facts.length && !suggestions.length}
		<p class="soft">Nothing found.</p>
	{/if}
</main>

<EditFact bind:this={editFact} {store} />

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

	.filters {
		display: flex;
		flex-wrap: wrap;
		gap: var(--gap);
	}

	.query {
		flex: 999 1 280px;
	}

	.type {
		flex: 1 1 180px;
	}

	#search {
		font-size: var(--text-lg);
	}

	section {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 10px;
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

	ul {
		align-self: stretch;
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	/* Subjects sit in one box with lines between them, so a long list scans fast. */
	.subjects {
		gap: 0;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--paper);
	}

	.subjects li + li {
		border-top: 1px solid var(--line);
	}

	.subject {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px 10px;
		min-height: 48px;
		box-sizing: border-box;
		padding: 8px 14px;
		border-radius: var(--radius);
		color: inherit;
		text-decoration: none;
	}

	.subject:hover {
		background: var(--subtle);
	}

	.name {
		font-weight: 500;
	}

	.soft {
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}

	.note {
		flex-basis: 100%;
	}

	p {
		margin: 0;
	}

	.suggestions a {
		color: var(--accent-ink);
	}

	@media (max-width: 640px) {
		.layout {
			padding: 12px 12px 32px;
			gap: 20px;
		}
	}
</style>
