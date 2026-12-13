<!--
	The fields of one fact, from its subject to its tags. Shared by the entry
	form (a new fact) and the edit dialog (a saved one).

	Pick the subject first: its type decides which Kinds are offered. Once a
	Kind is picked, the fields it uses appear, then the fact text and tags.
	Fields the Kind doesn't use stay hidden.

	The parent owns `draft` (what's typed) and the save button. It calls
	check() to save: that returns the finished fact, or shows what's missing,
	moves focus to the first problem, and returns null.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import AddName from './AddName.svelte';
	import EntityPicker from './EntityPicker.svelte';
	import KindPicker from './KindPicker.svelte';
	import TagInput from './TagInput.svelte';
	import { factText } from './template';
	import type { EntryStore, FactDraft } from './store.svelte';
	import type { NewFact } from './types';

	type Props = {
		store: EntryStore;
		draft: FactDraft;
		// The rest is for a saved fact, which already has a place in the story.
		place?: { chapterId: string; sequence: number }; // left out: the end of the current chapter
		keepKindId?: string | null; // its Kind, offered even if the subject's type has changed since
		typeBeforeFact?: { typeId: string; subtypeId?: string | null } | null; // the subject's type until this fact
	};

	let { store, draft = $bindable(), place, keepKindId = null, typeBeforeFact }: Props = $props();

	const uid = $props.id(); // unique, so two sets of fields can share a page
	let root: HTMLDivElement;
	let addingNameType = $state(false);

	// After a save attempt, problems show and update as they're fixed.
	let attempted = $state(false);
	const errors = $derived(attempted ? validate() : {});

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

	// What a new type has to differ from.
	const typeBefore = $derived(typeBeforeFact === undefined ? subject : typeBeforeFact);

	const previous = $derived(
		subject && kind?.valueType === 'number'
			? store.previousValue(subject.id, kind.id, draft.aboutId, place)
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

	// Puts keyboard focus on a field by its data-field name. The Kind field
	// opens with its "Edit list" button, so aim past it at the first Kind
	// (or "+ Add Kind" when the list is empty).
	export function focusField(name: string) {
		const field = root.querySelector(`[data-field="${name}"]`);
		const target =
			(name === 'kind'
				? field?.querySelector<HTMLElement>('input[type="radio"], button.kind')
				: null) ?? field?.querySelector<HTMLElement>(':is(input, textarea, select, button)');
		target?.focus();
	}

	// Closes the New name type panel and puts focus back where it makes sense:
	// the Name type list if one was picked, "+ New name type" if cancelled.
	async function closeNameType(focusId: 'new-name-type' | 'add-name-type') {
		addingNameType = false;
		await tick(); // wait for the button to come back
		document.getElementById(`${uid}-${focusId}`)?.focus();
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
			draft.newTypeId === typeBefore?.typeId &&
			(draft.newSubtypeId || null) === (typeBefore?.subtypeId ?? null)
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

	/** The finished fact and its sentence, or null if something needs fixing first. */
	export function check(): { fact: Omit<NewFact, 'parentFactId'>; text: string } | null {
		attempted = true;
		const first = Object.keys(validate())[0];
		if (first) {
			// Move focus to the first problem so it's seen.
			focusField(first);
			return null;
		}
		attempted = false;
		return {
			fact: {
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
				tagIds: [...draft.tagIds]
			},
			text: draft.body.trim() || preview || ''
		};
	}
</script>

<div class="fields" bind:this={root}>
	<div class="pair">
		<div data-field="subject">
			<EntityPicker
				{store}
				id={`${uid}-subject`}
				label="Subject"
				bind:value={draft.subjectId}
				excludeId={draft.aboutId}
				invalid={!!errors.subject}
				describedby={`${uid}-subject-error`}
			/>
			{#if errors.subject}<p class="error" id={`${uid}-subject-error`}>{errors.subject}</p>{/if}
		</div>
	</div>

	{#if subject}
		<div data-field="kind" class="field">
			<KindPicker
				{store}
				bind:value={draft.kindId}
				subjectTypeId={subject.typeId}
				keepId={keepKindId}
				invalid={!!errors.kind}
			/>
			{#if errors.kind}<p class="error" id="kind-error">{errors.kind}</p>{/if}
		</div>

		{#if kind}
			{#if kind.needsRelatedEntity || kind.valueType !== 'none' || kind.changesEntityType || kind.addsName || showsQuantity}
				<div class="details">
					{#if kind.needsRelationshipType}
						<div class="field" data-field="relationship">
							<label class="label" for={`${uid}-relationship`}>Relationship</label>
							<select
								id={`${uid}-relationship`}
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
								id={`${uid}-about`}
								label={kind.needsRelationshipType ? 'With' : 'About'}
								bind:value={draft.aboutId}
								allowedTypeIds={kind.aboutTypeIds}
								excludeId={draft.subjectId}
								invalid={!!errors.about}
								describedby={`${uid}-about-error`}
							/>
							{#if errors.about}<p class="error" id={`${uid}-about-error`}>{errors.about}</p>{/if}
						</div>
					{/if}

					{#if showsQuantity}
						<div class="field" data-field="quantity">
							<label class="label" for={`${uid}-quantity`}>Quantity</label>
							<!-- Starts at 1, selected on focus so typing replaces it. -->
							<input
								id={`${uid}-quantity`}
								class="input number"
								type="text"
								inputmode="numeric"
								bind:value={draft.quantityInput}
								onfocus={(e) => e.currentTarget.select()}
								aria-invalid={!!errors.quantity}
								aria-describedby={`${uid}-quantity-error`}
								autocomplete="off"
							/>
							{#if errors.quantity}
								<p class="error" id={`${uid}-quantity-error`}>{errors.quantity}</p>
							{/if}
						</div>
					{/if}

					{#if kind.valueType !== 'none'}
						<div class="field value" data-field="value">
							<label class="label" for={`${uid}-value`}>
								Value
								{#if !kind.valueRequired}<span class="optional">(optional)</span>{/if}
							</label>
							<input
								id={`${uid}-value`}
								class="input"
								class:number={kind.valueType === 'number'}
								type="text"
								inputmode={kind.valueType === 'number' ? 'decimal' : 'text'}
								bind:value={draft.valueInput}
								aria-invalid={!!errors.value}
								aria-describedby={`${uid}-value-help`}
								autocomplete="off"
							/>
							<div id={`${uid}-value-help`}>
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
							<label class="label" for={`${uid}-new-type`}>New type</label>
							<!-- A new type starts with no sub-type. The current type stays
							     pickable when it has sub-types, to change just the sub-type. -->
							<select
								id={`${uid}-new-type`}
								class="input"
								bind:value={draft.newTypeId}
								onchange={() => (draft.newSubtypeId = '')}
								aria-invalid={!!errors.newType}
								aria-describedby={`${uid}-new-type-help`}
							>
								<option value="" disabled>Pick one</option>
								{#each store.entityTypes as t (t.id)}
									<option
										value={t.id}
										disabled={t.id === typeBefore?.typeId && !store.subtypesOf(t.id).length}
									>
										{t.name}
									</option>
								{/each}
							</select>
							<div id={`${uid}-new-type-help`}>
								{#if errors.newType}<p class="error">{errors.newType}</p>{/if}
							</div>
						</div>

						{#if newSubtypes.length}
							<div class="field" data-field="newSubtype">
								<label class="label" for={`${uid}-new-subtype`}>
									New sub-type <span class="optional">(optional)</span>
								</label>
								<select id={`${uid}-new-subtype`} class="input" bind:value={draft.newSubtypeId}>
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
							<label class="label" for={`${uid}-new-name`}>Name</label>
							<input
								id={`${uid}-new-name`}
								class="input"
								bind:value={draft.newName}
								aria-invalid={!!errors.newName}
								autocomplete="off"
							/>
							{#if errors.newName}<p class="error">{errors.newName}</p>{/if}
						</div>

						<div class="field" data-field="newNameType">
							<label class="label" for={`${uid}-new-name-type`}>Name type</label>
							<select
								id={`${uid}-new-name-type`}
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
									id={`${uid}-add-name-type`}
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
									id={`${uid}-new-name-type-name`}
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
				<label class="label" for={`${uid}-body`}>
					Fact
					{#if kind?.textTemplate}<span class="optional">(optional)</span>{/if}
				</label>
				<textarea
					id={`${uid}-body`}
					class="input body"
					rows="2"
					bind:value={draft.body}
					aria-invalid={!!errors.body}
					aria-describedby={`${uid}-body-help`}
					placeholder={preview ?? ''}></textarea>
				<div id={`${uid}-body-help`}>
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
				<TagInput {store} id={`${uid}-tags`} bind:value={draft.tagIds} />
			</div>
		{/if}
	{/if}
</div>

<style>
	.fields {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	.fields p {
		margin: 0;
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
</style>
