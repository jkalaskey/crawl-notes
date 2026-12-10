<!--
	New subject (Phase 3a prototype): add an entity without logging a fact.
	Its name, type and optional sub-type are revealed in the chosen chapter,
	which starts on the header's chapter. Sub-types show only for a type that
	has them. "+ New sub-type" adds one to the picked type, with the same
	duplicate checks as new Kinds. Names don't have to be unique, so a name that's already
	used gets a warning, not a block.
-->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { nearMatches, normalizeName } from '#lib/entry/similar.ts';
	import { getEntryStore } from '#lib/entry/store.svelte.ts';
	import type { Entity } from '#lib/entry/types.ts';

	const store = getEntryStore();

	let name = $state('');
	let typeId = $state('');
	let subtypeId = $state(''); // '' = no sub-type
	let addingSubtype = $state(false);
	let newSubtypeName = $state('');
	let newSubtypeInput = $state<HTMLInputElement>();
	let chapterId = $state(store.chapterId);
	let internalName = $state('');
	let notes = $state('');
	let attempted = $state(false);
	let added = $state<Entity | null>(null);
	let nameInput: HTMLInputElement;

	// Follow the header when it moves to another chapter.
	$effect(() => {
		chapterId = store.chapterId;
	});

	const sameName = $derived(
		name.trim() ? store.entities.filter((e) => normalizeName(e.name) === normalizeName(name)) : []
	);
	const close = $derived(name.trim() ? nearMatches(name, store.entities).slice(0, 3) : []);
	const subtypes = $derived(store.subtypesOf(typeId));

	// Duplicate checks for a new sub-type, within the picked type only.
	const subtypeExists = $derived(
		subtypes.find((s) => normalizeName(s.name) === normalizeName(newSubtypeName)) ?? null
	);
	const subtypeNear = $derived(
		newSubtypeName.trim() ? nearMatches(newSubtypeName, subtypes).slice(0, 3) : []
	);

	function openAddSubtype() {
		addingSubtype = true;
		// Wait for the field to appear, then focus it.
		queueMicrotask(() => newSubtypeInput?.focus());
	}

	function closeAddSubtype() {
		addingSubtype = false;
		newSubtypeName = '';
	}

	function addSubtype() {
		if (!newSubtypeName.trim() || subtypeExists) return;
		subtypeId = store.addSubtype(typeId, newSubtypeName).id;
		closeAddSubtype();
	}

	// Picking another type starts over: no sub-type, no half-typed new one.
	function onTypeChange() {
		subtypeId = '';
		closeAddSubtype();
	}
	const recent = $derived(store.entities.filter((e) => e.isNew).toReversed());

	const errors = $derived({
		name: attempted && !name.trim() ? 'Enter a name.' : '',
		type: attempted && !typeId ? 'Pick a type.' : ''
	});

	function save(event: SubmitEvent) {
		event.preventDefault();
		attempted = true;
		if (!name.trim()) return nameInput.focus();
		if (!typeId) return document.querySelector<HTMLElement>('[name="type"]')?.focus();

		added = store.addEntity(name, typeId, subtypeId || null, {
			firstChapterId: chapterId,
			internalName,
			notes
		});
		name = '';
		typeId = '';
		subtypeId = '';
		internalName = '';
		notes = '';
		attempted = false;
		nameInput.focus();
	}

	function logFact(entity: Entity) {
		store.pendingSubjectId = entity.id;
		goto('/entry');
	}
</script>

<svelte:head>
	<title>New subject · Crawl Notes</title>
</svelte:head>

<main class="layout">
	<div class="form-column">
		<form class="card form" onsubmit={save} novalidate aria-label="New subject">
			{#if added}
				<div class="added" role="status">
					<p><strong>{added.name}</strong> added.</p>
					<button type="button" class="button" onclick={() => logFact(added!)}>
						Log a fact about it
					</button>
				</div>
			{/if}

			<div class="field">
				<label class="label" for="name">Name</label>
				<input
					id="name"
					class="input big"
					bind:this={nameInput}
					bind:value={name}
					aria-invalid={!!errors.name}
					aria-describedby="name-check"
					autocomplete="off"
				/>
				<div id="name-check" aria-live="polite">
					{#if errors.name}
						<p class="error">{errors.name}</p>
					{:else if sameName.length}
						<p class="warn">
							Already used by
							{sameName.map((e) => `${e.name} (${store.typeLabel(e)})`).join(', ')}. Add a private
							label to tell them apart.
						</p>
					{:else if close.length}
						<p class="warn">
							Close to {close.map((e) => `${e.name} (${store.typeLabel(e)})`).join(', ')}.
						</p>
					{/if}
				</div>
			</div>

			<fieldset class="types" class:invalid={!!errors.type}>
				<legend class="label">Type</legend>
				<div class="chips">
					{#each store.entityTypes as t (t.id)}
						<label class="type">
							<!-- A different type starts with no sub-type. -->
							<input
								type="radio"
								name="type"
								value={t.id}
								bind:group={typeId}
								onchange={onTypeChange}
							/>
							<span>{t.name}</span>
						</label>
					{/each}
				</div>
				{#if errors.type}<p class="error">{errors.type}</p>{/if}
			</fieldset>

			{#if typeId}
				<fieldset class="types">
					<legend class="label">Sub-type <span class="optional">(optional)</span></legend>
					<div class="chips">
						{#if subtypes.length}
							<label class="type">
								<input type="radio" name="subtype" value="" bind:group={subtypeId} />
								<span>None</span>
							</label>
						{/if}
						{#each subtypes as s (s.id)}
							<label class="type">
								<input type="radio" name="subtype" value={s.id} bind:group={subtypeId} />
								<span>{s.name}</span>
							</label>
						{/each}
						{#if !addingSubtype}
							<button type="button" class="add-chip" onclick={openAddSubtype}>
								+ New sub-type
							</button>
						{/if}
					</div>

					{#if addingSubtype}
						<!-- Enter in this field adds the sub-type instead of the subject. -->
						<div class="add-panel" role="group" aria-label="Add a sub-type">
							<div class="field">
								<label class="label" for="new-subtype">
									New sub-type for {store.typeName(typeId)}
								</label>
								<input
									id="new-subtype"
									class="input"
									bind:this={newSubtypeInput}
									bind:value={newSubtypeName}
									aria-invalid={!!subtypeExists}
									aria-describedby="new-subtype-check"
									autocomplete="off"
									onkeydown={(e) => {
										if (e.key === 'Enter') {
											e.preventDefault();
											addSubtype();
										}
										if (e.key === 'Escape') closeAddSubtype();
									}}
								/>
								<div id="new-subtype-check" aria-live="polite">
									{#if subtypeExists}
										<p class="error">
											“{subtypeExists.name}” already exists.
											<button
												type="button"
												class="link"
												onclick={() => {
													subtypeId = subtypeExists.id;
													closeAddSubtype();
												}}
											>
												Use it
											</button>
										</p>
									{:else if subtypeNear.length}
										<p class="warn">
											Close to:
											{#each subtypeNear as s, i (s.id)}
												{#if i > 0},
												{/if}<button
													type="button"
													class="link"
													onclick={() => {
														subtypeId = s.id;
														closeAddSubtype();
													}}
												>
													{s.name}
												</button>
											{/each}
										</p>
									{/if}
								</div>
							</div>
							<div class="actions">
								<button type="button" class="button" onclick={closeAddSubtype}>Cancel</button>
								<button
									type="button"
									class="button primary"
									disabled={!newSubtypeName.trim() || !!subtypeExists}
									onclick={addSubtype}
								>
									Add sub-type
								</button>
							</div>
						</div>
					{/if}
				</fieldset>
			{/if}

			<div class="field">
				<label class="label" for="first-chapter">First appears in</label>
				<select id="first-chapter" class="input" bind:value={chapterId}>
					{#each store.books as book (book.id)}
						<optgroup label={`${book.label}: ${book.title}`}>
							{#each store.orderedChapters.filter((c) => c.bookId === book.id) as c (c.id)}
								<option value={c.id}>{store.chapterName(c.id)}</option>
							{/each}
						</optgroup>
					{/each}
				</select>
			</div>

			<div class="pair">
				<div class="field">
					<label class="label" for="internal-name">
						Private label <span class="optional">(optional)</span>
					</label>
					<input id="internal-name" class="input" bind:value={internalName} autocomplete="off" />
				</div>
				<div class="field">
					<label class="label" for="notes">
						Private notes <span class="optional">(optional)</span>
					</label>
					<textarea id="notes" class="input" rows="2" bind:value={notes}></textarea>
				</div>
			</div>

			<div class="save-bar">
				<button type="submit" class="button primary save">Add subject</button>
			</div>
		</form>
	</div>

	<section class="card list-column" aria-labelledby="recent-title">
		<h2 id="recent-title">Added this session</h2>
		{#if recent.length === 0}
			<p class="hint">None yet.</p>
		{:else}
			<ul>
				{#each recent as e (e.id)}
					<li>
						<div>
							<span class="entity-name">{e.name}</span>
							<span class="chip">{store.typeLabel(e)}</span>
							{#if e.internalName}<span class="private">{e.internalName}</span>{/if}
							{#if e.firstChapterId}
								<p class="hint">{store.chapterName(e.firstChapterId)}</p>
							{/if}
						</div>
						<button type="button" class="button quiet" onclick={() => logFact(e)}>
							Log a fact
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
</main>

<style>
	.layout {
		max-width: 1280px;
		margin: 0 auto;
		padding: 24px 32px 48px;
		box-sizing: border-box;
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 24px;
	}

	.form-column {
		flex: 999 1 560px;
		min-width: 0;
	}

	.list-column {
		flex: 1 1 320px;
		min-width: 0;
	}

	.form {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	p {
		margin: 0;
	}

	.added {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 10px 14px;
		border-left: 4px solid var(--ok);
		border-radius: var(--radius);
		background: var(--ok-wash);
	}

	.big {
		font-size: var(--text-lg);
	}

	.warn {
		font-size: var(--text-sm);
		color: var(--warn-ink);
	}

	.types {
		border: none;
		margin: 0;
		padding: 0;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	legend {
		padding: 0;
		margin-bottom: 8px;
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	/* Radio buttons drawn as chips. The real radio stays for keyboards and screen readers. */
	.type {
		position: relative;
	}

	.type input {
		position: absolute;
		opacity: 0;
		inset: 0;
		margin: 0;
		cursor: pointer;
	}

	.type span {
		display: flex;
		align-items: center;
		min-height: var(--touch);
		padding: 0 14px;
		box-sizing: border-box;
		border: 1px solid var(--line-strong);
		border-radius: 999px;
		background: var(--paper);
	}

	.type input:checked + span {
		border-color: var(--ink);
		background: var(--ink);
		color: #fff;
	}

	.type input:focus-visible + span {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	/* "+ New sub-type": shaped like the chips, with a dashed edge. */
	.add-chip {
		min-height: var(--touch);
		padding: 0 14px;
		border: 1px dashed var(--line-strong);
		border-radius: 999px;
		background: none;
		color: var(--accent-ink);
		font: inherit;
		cursor: pointer;
	}

	.add-chip:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.add-panel {
		display: flex;
		flex-direction: column;
		gap: 12px;
		margin-top: 4px;
		padding: 16px;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: var(--subtle);
	}

	.link {
		border: none;
		background: none;
		padding: 0;
		color: var(--accent-ink);
		font: inherit;
		text-decoration: underline;
		cursor: pointer;
	}

	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
	}

	.types.invalid .type span {
		border-color: var(--danger);
	}

	.pair {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: var(--gap);
	}

	.save-bar {
		position: sticky;
		bottom: 0;
		display: flex;
		justify-content: flex-end;
		margin: 0 -24px -24px;
		padding: 12px 24px;
		border-top: 1px solid var(--line);
		border-radius: 0 0 var(--radius-lg) var(--radius-lg);
		background: var(--paper);
	}

	h2 {
		margin: 0 0 12px;
		font-family: var(--font-display);
		font-size: 1.125rem;
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	li {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
		padding: 10px 12px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
	}

	.entity-name {
		font-weight: 500;
		margin-right: 6px;
	}

	.private {
		margin-left: 6px;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}

	@media (max-width: 640px) {
		.layout {
			padding: 12px 12px 32px;
			gap: 16px;
		}

		.save-bar {
			margin: 0 -16px -16px;
			padding: 10px 16px calc(10px + env(safe-area-inset-bottom));
		}

		.save {
			flex: 1;
			min-height: 52px;
		}
	}
</style>
