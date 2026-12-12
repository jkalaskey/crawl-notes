<!--
	The fact entry form. The book and chapter sit at the top (every fact
	goes into that chapter). Pick the subject first: its type decides which
	Kinds are offered. Once a Kind is picked, the fields it uses appear,
	then the fact text and tags. Fields the Kind doesn't use stay hidden.

	Saving keeps the subject (the next fact is often about the same one)
	and clears everything else. Ctrl+Enter (Cmd+Enter on a Mac) saves.

	What's typed lives in the store (`factDraft`), so a half-filled fact is
	still here after a visit to the New subject screen.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import AddName from './AddName.svelte';
	import ChapterBar from './ChapterBar.svelte';
	import EntityPicker from './EntityPicker.svelte';
	import KindPicker from './KindPicker.svelte';
	import TagInput from './TagInput.svelte';
	import { factText } from './template';
	import type { EntryStore } from './store.svelte';

	type Props = {
		store: EntryStore;
		leadId: string | null; // set when adding a fact grouped under a lead fact
		leadText: string;
	};

	let { store, leadId = $bindable(), leadText }: Props = $props();

	// The form's fields. They live in the store, so they outlast this page.
	const draft = $derived(store.factDraft);
	let addingNameType = $state(false);

	// After a save attempt, problems show and update as they're fixed.
	let attempted = $state(false);
	const errors = $derived(attempted ? validate() : {});
	let savedMessage = $state('');

	const subject = $derived(store.entity(draft.subjectId));
	const kind = $derived(store.kind(draft.kindId));
	const about = $derived(store.entity(draft.aboutId));
	const relationship = $derived(
		store.relationshipTypes.find((r) => r.id === draft.relationshipTypeId)
	);
	const newSubtypes = $derived(store.subtypesOf(draft.newTypeId));

	const valueNumber = $derived(
		kind?.valueType === 'number' && draft.valueInput.trim() !== '' ? Number(draft.valueInput) : null
	);
	const valueText = $derived(
		kind?.valueType === 'text' && draft.valueInput.trim() !== '' ? draft.valueInput.trim() : null
	);

	// Shown for things that come several at once, like items and mobs.
	const showsQuantity = $derived(store.takesQuantity(kind, subject, about));

	// A whole number, 1 or more. Anything else is null, and validate() says so.
	const quantity = $derived(
		showsQuantity && /^\d+$/.test(draft.quantityInput.trim()) && Number(draft.quantityInput) > 0
			? Number(draft.quantityInput)
			: null
	);

	const previous = $derived(
		subject && kind?.valueType === 'number'
			? store.previousValue(subject.id, kind.id, draft.aboutId)
			: null
	);

	// The sentence the Kind's template makes, shown while the text is blank.
	const preview = $derived(
		kind?.textTemplate
			? factText({
					template: kind.textTemplate,
					body: null,
					valueNumber,
					valueText,
					aboutName: about?.name ?? null,
					relationshipName: relationship?.name ?? null,
					previousNumber: previous?.value ?? null,
					quantity
				})
			: null
	);

	// The save bar's height, shared as a CSS variable so a field reached with
	// Tab scrolls clear of it (see scroll-padding in entry.css).
	let saveBarHeight = $state(0);
	$effect(() => {
		const root = document.documentElement.style;
		root.setProperty('--save-bar-height', `${saveBarHeight}px`);
		return () => root.removeProperty('--save-bar-height');
	});

	// Puts keyboard focus on a field by its data-field name. The Kind field
	// opens with its "Edit list" button, so aim past it at the first Kind
	// (or "+ Add Kind" when the list is empty).
	function focusField(name: string) {
		const field = document.querySelector(`[data-field="${name}"]`);
		const target =
			(name === 'kind'
				? field?.querySelector<HTMLElement>('input[name="kind"], button.kind')
				: null) ?? field?.querySelector<HTMLElement>(':is(input, textarea, select, button)');
		target?.focus();
	}

	// Closes the New name type panel and puts focus back where it makes sense:
	// the Name type list if one was picked, "+ New name type" if cancelled.
	async function closeNameType(focusId: 'new-name-type' | 'add-name-type') {
		addingNameType = false;
		await tick(); // wait for the button to come back
		document.getElementById(focusId)?.focus();
	}

	// A Kind change clears fields the new Kind doesn't use.
	$effect(() => {
		if (!kind?.needsRelatedEntity) draft.aboutId = null;
		if (!kind?.needsRelationshipType) draft.relationshipTypeId = '';
		if (!kind?.changesEntityType) {
			draft.newTypeId = '';
			draft.newSubtypeId = '';
		}
		if (!kind?.addsName) {
			draft.newName = '';
			draft.newNameTypeId = '';
			addingNameType = false;
		}
		if (!kind || kind.valueType === 'none') draft.valueInput = '';
		if (!showsQuantity) draft.quantityInput = '1';
	});

	function validate() {
		const e: Record<string, string> = {};
		if (!subject) e.subject = 'Pick who or what this fact is about.';
		if (!kind) e.kind = 'Pick a Kind.';
		if (!draft.body.trim() && !kind?.textTemplate)
			e.body = 'Write the fact. This Kind has no sentence template.';
		if (kind?.needsRelatedEntity && !about) e.about = 'This Kind needs an entity to point at.';
		if (kind?.needsRelationshipType && !draft.relationshipTypeId)
			e.relationship = 'Pick a relationship.';
		if (showsQuantity && quantity === null) e.quantity = 'Enter a whole number, 1 or more.';
		if (kind?.changesEntityType && !draft.newTypeId) e.newType = 'Pick the new type.';
		// Keeping the same type is fine when the sub-type changes.
		else if (
			kind?.changesEntityType &&
			draft.newTypeId === subject?.typeId &&
			(draft.newSubtypeId || null) === (subject?.subtypeId ?? null)
		)
			e.newType = 'That’s already its type. Pick a different type or sub-type.';
		if (kind?.addsName && !draft.newName.trim()) e.newName = 'Enter the name.';
		if (kind?.addsName && !draft.newNameTypeId) e.newNameType = 'Pick a name type.';
		if (kind?.valueRequired && draft.valueInput.trim() === '') e.value = 'This Kind needs a value.';
		if (
			kind?.valueType === 'number' &&
			draft.valueInput.trim() !== '' &&
			Number.isNaN(Number(draft.valueInput))
		)
			e.value = 'Enter a number.';
		return e;
	}

	function save(event?: SubmitEvent) {
		event?.preventDefault();
		attempted = true;
		const first = Object.keys(validate())[0];
		if (first) {
			// Move focus to the first problem so it's seen.
			focusField(first);
			return;
		}

		store.saveFact({
			entityId: subject!.id,
			kindId: kind!.id,
			relatedEntityId: draft.aboutId,
			relationshipTypeId: draft.relationshipTypeId || null,
			newTypeId: draft.newTypeId || null,
			newSubtypeId: draft.newSubtypeId || null,
			newName: draft.newName.trim() || null,
			newNameTypeId: draft.newNameTypeId || null,
			body: draft.body.trim() || null,
			valueNumber,
			valueText,
			quantity,
			tagIds: [...draft.tagIds],
			parentFactId: leadId
		});
		// When a Subject type change is saved, the entity takes its new type.
		if (kind!.changesEntityType && subject) {
			subject.typeId = draft.newTypeId;
			subject.subtypeId = draft.newSubtypeId || null;
		}

		savedMessage = `Saved: ${draft.body.trim() || preview}`;
		attempted = false;
		store.clearFactDraft();
		// Back to the top: the next fact starts with its Kind.
		focusField('kind');
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
			event.preventDefault();
			save();
		}
	}
</script>

<div class="card">
	<!-- Outside the <form>: the chapter picker has a small form of its own. -->
	<div class="chapter-bar">
		<ChapterBar />
	</div>

	<!-- The keydown listener catches Ctrl+Enter from any field inside the form. -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<form class="form" onsubmit={save} {onkeydown} novalidate aria-label="New fact">
		{#if leadId}
			<div class="group-banner">
				<div>
					<p class="hint">Adding a related fact under</p>
					<p class="lead-text">{leadText}</p>
				</div>
				<button type="button" class="button" onclick={() => (leadId = null)}>Done</button>
			</div>
		{/if}

		<div class="pair">
			<div data-field="subject">
				<EntityPicker
					{store}
					id="subject"
					label="Subject"
					bind:value={draft.subjectId}
					excludeId={draft.aboutId}
					invalid={!!errors.subject}
					describedby="subject-error"
				/>
				{#if errors.subject}<p class="error" id="subject-error">{errors.subject}</p>{/if}
			</div>
		</div>

		{#if subject}
			<div data-field="kind" class="field">
				<KindPicker
					{store}
					bind:value={draft.kindId}
					subjectTypeId={subject.typeId}
					invalid={!!errors.kind}
				/>
				{#if errors.kind}<p class="error" id="kind-error">{errors.kind}</p>{/if}
			</div>

			{#if kind}
				{#if kind.needsRelatedEntity || kind.valueType !== 'none' || kind.changesEntityType || kind.addsName || showsQuantity}
					<div class="details">
						{#if kind.needsRelationshipType}
							<div class="field" data-field="relationship">
								<label class="label" for="relationship">Relationship</label>
								<select
									id="relationship"
									class="input"
									bind:value={draft.relationshipTypeId}
									aria-invalid={!!errors.relationship}
								>
									<option value="" disabled>Pick one</option>
									{#each store.relationshipTypes as r (r.id)}
										<option value={r.id}>{r.name}</option>
									{/each}
								</select>
								{#if errors.relationship}<p class="error">{errors.relationship}</p>{/if}
							</div>
						{/if}

						{#if kind.needsRelatedEntity}
							<div data-field="about">
								<EntityPicker
									{store}
									id="about"
									label={kind.needsRelationshipType ? 'With' : 'About'}
									bind:value={draft.aboutId}
									allowedTypeIds={kind.aboutTypeIds}
									excludeId={draft.subjectId}
									invalid={!!errors.about}
									describedby="about-error"
								/>
								{#if errors.about}<p class="error" id="about-error">{errors.about}</p>{/if}
							</div>
						{/if}

						{#if showsQuantity}
							<div class="field" data-field="quantity">
								<label class="label" for="quantity">Quantity</label>
								<!-- Starts at 1, selected on focus so typing replaces it. -->
								<input
									id="quantity"
									class="input number"
									type="text"
									inputmode="numeric"
									bind:value={draft.quantityInput}
									onfocus={(e) => e.currentTarget.select()}
									aria-invalid={!!errors.quantity}
									aria-describedby="quantity-error"
									autocomplete="off"
								/>
								{#if errors.quantity}
									<p class="error" id="quantity-error">{errors.quantity}</p>
								{/if}
							</div>
						{/if}

						{#if kind.valueType !== 'none'}
							<div class="field value" data-field="value">
								<label class="label" for="value">
									Value
									{#if !kind.valueRequired}<span class="optional">(optional)</span>{/if}
								</label>
								<input
									id="value"
									class="input"
									class:number={kind.valueType === 'number'}
									type="text"
									inputmode={kind.valueType === 'number' ? 'decimal' : 'text'}
									bind:value={draft.valueInput}
									aria-invalid={!!errors.value}
									aria-describedby="value-help"
									autocomplete="off"
								/>
								<div id="value-help">
									{#if errors.value}
										<p class="error">{errors.value}</p>
									{:else if previous}
										<p class="hint">
											Last logged: <strong>{previous.value}</strong> in {store.chapterName(
												previous.chapterId
											)}
										</p>
									{/if}
								</div>
							</div>
						{/if}

						{#if kind.changesEntityType}
							<div class="field" data-field="newType">
								<label class="label" for="new-type">New type</label>
								<!-- A new type starts with no sub-type. The current type stays
							     pickable when it has sub-types, to change just the sub-type. -->
								<select
									id="new-type"
									class="input"
									bind:value={draft.newTypeId}
									onchange={() => (draft.newSubtypeId = '')}
									aria-invalid={!!errors.newType}
									aria-describedby="new-type-help"
								>
									<option value="" disabled>Pick one</option>
									{#each store.entityTypes as t (t.id)}
										<option
											value={t.id}
											disabled={t.id === subject?.typeId && !store.subtypesOf(t.id).length}
										>
											{t.name}
										</option>
									{/each}
								</select>
								<div id="new-type-help">
									{#if errors.newType}<p class="error">{errors.newType}</p>{/if}
								</div>
							</div>

							{#if newSubtypes.length}
								<div class="field" data-field="newSubtype">
									<label class="label" for="new-subtype">
										New sub-type <span class="optional">(optional)</span>
									</label>
									<select id="new-subtype" class="input" bind:value={draft.newSubtypeId}>
										<option value="">None</option>
										{#each newSubtypes as s (s.id)}
											<option value={s.id}>{s.name}</option>
										{/each}
									</select>
								</div>
							{/if}
						{/if}

						{#if kind.addsName}
							<div class="field" data-field="newName">
								<label class="label" for="new-name">Name</label>
								<input
									id="new-name"
									class="input"
									bind:value={draft.newName}
									aria-invalid={!!errors.newName}
									autocomplete="off"
								/>
								{#if errors.newName}<p class="error">{errors.newName}</p>{/if}
							</div>

							<div class="field" data-field="newNameType">
								<label class="label" for="new-name-type">Name type</label>
								<select
									id="new-name-type"
									class="input"
									bind:value={draft.newNameTypeId}
									aria-invalid={!!errors.newNameType}
								>
									<option value="" disabled>Pick one</option>
									{#each store.nameTypes as t (t.id)}
										<option value={t.id}>{t.name}</option>
									{/each}
								</select>
								{#if errors.newNameType}<p class="error">{errors.newNameType}</p>{/if}
								{#if !addingNameType}
									<button
										type="button"
										id="add-name-type"
										class="button quiet add-name-type"
										onclick={() => (addingNameType = true)}
									>
										+ New name type
									</button>
								{/if}
							</div>

							{#if addingNameType}
								<div class="span-all">
									<AddName
										id="new-name-type-name"
										label="New name type"
										action="Add name type"
										existing={store.nameTypes}
										onadd={(name) => {
											draft.newNameTypeId = store.addNameType(name).id;
											closeNameType('new-name-type');
										}}
										onuse={(id) => {
											draft.newNameTypeId = id;
											closeNameType('new-name-type');
										}}
										oncancel={() => closeNameType('add-name-type')}
									/>
								</div>
							{/if}
						{/if}
					</div>
				{/if}

				<div class="field" data-field="body">
					<label class="label" for="body">
						Fact
						{#if kind?.textTemplate}<span class="optional">(optional)</span>{/if}
					</label>
					<textarea
						id="body"
						class="input body"
						rows="2"
						bind:value={draft.body}
						aria-invalid={!!errors.body}
						aria-describedby="body-help"
						placeholder={preview ?? ''}></textarea>
					<div id="body-help">
						{#if errors.body}<p class="error">{errors.body}</p>{/if}
						{#if preview}
							<p class="preview" class:overridden={!!draft.body.trim()}>
								<span class="preview-label">
									{draft.body.trim() ? 'Your text replaces' : 'Leave blank to use'}
								</span>
								{preview}
							</p>
						{/if}
					</div>
				</div>

				<div class="pair">
					<TagInput {store} bind:value={draft.tagIds} />
				</div>
			{/if}
		{/if}

		<div class="save-bar" bind:clientHeight={saveBarHeight}>
			<p class="visually-hidden" role="status">{savedMessage}</p>
			<button type="submit" class="button primary save">
				{leadId ? 'Save related fact' : 'Save fact'}
			</button>
		</div>
	</form>
</div>

<style>
	.chapter-bar {
		margin-bottom: 20px;
		padding-bottom: 16px;
		border-bottom: 1px solid var(--line);
	}

	.form {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	.form p {
		margin: 0;
	}

	.group-banner {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 12px 14px;
		border-left: 4px solid var(--accent);
		border-radius: var(--radius);
		background: var(--accent-wash);
	}

	.lead-text {
		font-weight: 500;
	}

	.body {
		font-size: var(--text-lg);
	}

	.preview {
		padding: 8px 12px;
		border-radius: var(--radius);
		background: var(--subtle);
		border: 1px dashed var(--line-strong);
	}

	.preview.overridden {
		color: var(--ink-soft);
		text-decoration: line-through;
	}

	.preview-label {
		display: block;
		font-size: var(--text-sm);
		color: var(--ink-soft);
		text-decoration: none;
	}

	/* Two fields side by side when there's room, stacked on phones. */
	.pair {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: var(--gap);
	}

	.details {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		gap: var(--gap);
		padding: 16px;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: var(--subtle);
	}

	/* Spans the whole details grid. */
	.span-all {
		grid-column: 1 / -1;
	}

	.add-name-type {
		align-self: flex-start;
	}

	.number {
		font-family: var(--font-mono);
		font-size: var(--text-lg);
	}

	/* The save button stays in thumb reach at the bottom of a phone screen. */
	.save-bar {
		position: sticky;
		bottom: 0;
		z-index: 10;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 12px;
		margin: 0 -24px -24px;
		padding: 12px 24px;
		border-top: 1px solid var(--line);
		border-radius: 0 0 var(--radius-lg) var(--radius-lg);
		background: var(--paper);
	}

	.save {
		padding: 0 22px;
	}

	@media (max-width: 640px) {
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
