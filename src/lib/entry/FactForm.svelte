<!--
	The fact entry form. Order: the fact text first, then who it's about,
	then what Kind of fact it is. Fields the Kind doesn't use stay hidden.

	Saving keeps the subject (the next fact is often about the same one)
	and clears everything else. Ctrl+Enter (Cmd+Enter on a Mac) saves.
-->
<script lang="ts">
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

	// Form fields
	let body = $state('');
	let subjectId = $state<string | null>(null);
	let kindId = $state<string | null>(null);
	let aboutId = $state<string | null>(null);
	let relationshipTypeId = $state('');
	let newTypeId = $state('');
	let valueInput = $state('');
	let tagIds = $state<string[]>([]);
	let ref = $state('');

	// After a save attempt, problems show and update as they're fixed.
	let attempted = $state(false);
	const errors = $derived(attempted ? validate() : {});
	let savedMessage = $state('');
	let textarea: HTMLTextAreaElement;

	const subject = $derived(store.entity(subjectId));
	const kind = $derived(store.kind(kindId));
	const about = $derived(store.entity(aboutId));
	const relationship = $derived(store.relationshipTypes.find((r) => r.id === relationshipTypeId));

	const valueNumber = $derived(
		kind?.valueType === 'number' && valueInput.trim() !== '' ? Number(valueInput) : null
	);
	const valueText = $derived(
		kind?.valueType === 'text' && valueInput.trim() !== '' ? valueInput.trim() : null
	);

	const previous = $derived(
		subject && kind?.valueType === 'number'
			? store.previousValue(subject.id, kind.id, aboutId)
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
					previousNumber: previous?.value ?? null
				})
			: null
	);

	// A Kind change clears fields the new Kind doesn't use.
	$effect(() => {
		if (!kind?.needsRelatedEntity) aboutId = null;
		if (!kind?.needsRelationshipType) relationshipTypeId = '';
		if (!kind?.changesEntityType) newTypeId = '';
		if (!kind || kind.valueType === 'none') valueInput = '';
	});

	function validate() {
		const e: Record<string, string> = {};
		if (!subject) e.subject = 'Pick who or what this fact is about.';
		if (!kind) e.kind = 'Pick a Kind.';
		if (!body.trim() && !kind?.textTemplate)
			e.body = 'Write the fact. This Kind has no sentence template.';
		if (kind?.needsRelatedEntity && !about) e.about = 'This Kind needs an entity to point at.';
		if (kind?.needsRelationshipType && !relationshipTypeId) e.relationship = 'Pick a relationship.';
		if (kind?.changesEntityType && !newTypeId) e.newType = 'Pick the new type.';
		if (kind?.valueRequired && valueInput.trim() === '') e.value = 'This Kind needs a value.';
		if (
			kind?.valueType === 'number' &&
			valueInput.trim() !== '' &&
			Number.isNaN(Number(valueInput))
		)
			e.value = 'Enter a number.';
		return e;
	}

	function save(event?: SubmitEvent) {
		event?.preventDefault();
		attempted = true;
		const first = Object.keys(validate())[0];
		if (first) {
			// Move focus to the first problem so it's seen and heard.
			document
				.querySelector<HTMLElement>(`[data-field="${first}"] :is(input, textarea, select, button)`)
				?.focus();
			return;
		}

		store.saveFact({
			entityId: subject!.id,
			kindId: kind!.id,
			relatedEntityId: aboutId,
			relationshipTypeId: relationshipTypeId || null,
			newTypeId: newTypeId || null,
			body: body.trim() || null,
			valueNumber,
			valueText,
			ref: ref.trim() || null,
			tagIds,
			parentFactId: leadId
		});
		// When a Type change is saved, the entity takes its new type.
		if (kind!.changesEntityType && subject) subject.typeId = newTypeId;

		savedMessage = `Saved: ${body.trim() || preview}`;
		attempted = false;
		body = '';
		kindId = null;
		valueInput = '';
		tagIds = [];
		ref = '';
		textarea.focus();
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
			event.preventDefault();
			save();
		}
	}
</script>

<!-- The keydown listener catches Ctrl+Enter from any field inside the form. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<form class="card form" onsubmit={save} {onkeydown} novalidate aria-label="New fact">
	{#if leadId}
		<div class="group-banner">
			<div>
				<p class="hint">Adding a related fact under</p>
				<p class="lead-text">{leadText}</p>
			</div>
			<button type="button" class="button" onclick={() => (leadId = null)}>Done</button>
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
			bind:this={textarea}
			bind:value={body}
			aria-invalid={!!errors.body}
			aria-describedby="body-help"
			placeholder={preview ?? ''}></textarea>
		<div id="body-help">
			{#if errors.body}<p class="error">{errors.body}</p>{/if}
			{#if preview}
				<p class="preview" class:overridden={!!body.trim()}>
					<span class="preview-label">
						{body.trim() ? 'Your text replaces' : 'Leave blank to use'}
					</span>
					{preview}
				</p>
			{:else}
				<p class="hint">In your own words. Name first, present tense, stands on its own.</p>
			{/if}
		</div>
	</div>

	<div class="pair">
		<div data-field="subject">
			<EntityPicker
				{store}
				id="subject"
				label="Subject"
				bind:value={subjectId}
				excludeId={aboutId}
				invalid={!!errors.subject}
				describedby="subject-error"
			/>
			{#if errors.subject}<p class="error" id="subject-error">{errors.subject}</p>{/if}
		</div>
	</div>

	<div data-field="kind" class="field">
		<KindPicker
			{store}
			bind:value={kindId}
			subjectTypeId={subject?.typeId ?? null}
			invalid={!!errors.kind}
		/>
		{#if errors.kind}<p class="error" id="kind-error">{errors.kind}</p>{/if}
	</div>

	{#if kind && (kind.needsRelatedEntity || kind.valueType !== 'none' || kind.changesEntityType)}
		<div class="details">
			{#if kind.needsRelationshipType}
				<div class="field" data-field="relationship">
					<label class="label" for="relationship">Relationship</label>
					<select
						id="relationship"
						class="input"
						bind:value={relationshipTypeId}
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
						bind:value={aboutId}
						allowedTypeIds={kind.aboutTypeIds}
						excludeId={subjectId}
						invalid={!!errors.about}
						describedby="about-error"
					/>
					{#if errors.about}<p class="error" id="about-error">{errors.about}</p>{/if}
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
						bind:value={valueInput}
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
						{:else if kind.valueType === 'text'}
							<p class="hint">A short label, if there's a clean one.</p>
						{/if}
					</div>
				</div>
			{/if}

			{#if kind.changesEntityType}
				<div class="field" data-field="newType">
					<label class="label" for="new-type">New type</label>
					<select
						id="new-type"
						class="input"
						bind:value={newTypeId}
						aria-invalid={!!errors.newType}
					>
						<option value="" disabled>Pick one</option>
						{#each store.entityTypes as t (t.id)}
							<option value={t.id} disabled={t.id === subject?.typeId}>{t.name}</option>
						{/each}
					</select>
					{#if errors.newType}<p class="error">{errors.newType}</p>{/if}
				</div>
			{/if}
		</div>
	{/if}

	<div class="pair">
		<TagInput {store} bind:value={tagIds} />
		<div class="field">
			<label class="label" for="ref">
				Page or location <span class="optional">(optional)</span>
			</label>
			<input id="ref" class="input" bind:value={ref} placeholder="p. 47" autocomplete="off" />
		</div>
	</div>

	<div class="save-bar">
		<p class="hint shortcut">Ctrl+Enter saves · The chapter stays set</p>
		<p class="visually-hidden" role="status">{savedMessage}</p>
		<button type="submit" class="button primary save">
			{leadId ? 'Save related fact' : 'Save fact'}
		</button>
	</div>
</form>

<style>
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
		justify-content: space-between;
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

		.shortcut {
			display: none;
		}

		.save {
			flex: 1;
			min-height: 52px;
		}
	}
</style>
