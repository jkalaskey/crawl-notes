<!--
	Picks the fact's Kind. Only Kinds that apply to the subject's type are
	shown, with a switch to show the rest. "+ Add Kind" adds a new one
	without leaving the form, and warns about names close to existing Kinds.
-->
<script lang="ts">
	import { nearMatches, normalizeName } from './similar';
	import type { EntryStore } from './store.svelte';
	import type { ValueType } from './types';

	type Props = {
		store: EntryStore;
		value: string | null;
		subjectTypeId: string | null;
		invalid?: boolean;
	};

	let { store, value = $bindable(), subjectTypeId, invalid = false }: Props = $props();

	let showAll = $state(false);
	let adding = $state(false);
	let newName = $state('');
	let newValueType = $state<ValueType>('none');
	let newNeedsAbout = $state(false);
	let nameInput = $state<HTMLInputElement>();

	const fits = (k: { subjectTypeIds: string[] }) =>
		!subjectTypeId || k.subjectTypeIds.length === 0 || k.subjectTypeIds.includes(subjectTypeId);

	const hiddenCount = $derived(store.kinds.filter((k) => !fits(k)).length);
	// Always show the picked Kind, even if it doesn't fit the new subject.
	const shown = $derived(store.kinds.filter((k) => showAll || fits(k) || k.id === value));

	const exists = $derived(
		store.kinds.find((k) => normalizeName(k.name) === normalizeName(newName)) ?? null
	);
	const near = $derived(newName.trim() ? nearMatches(newName, store.kinds).slice(0, 3) : []);

	function openAdd() {
		adding = true;
		queueMicrotask(() => nameInput?.focus());
	}

	function add() {
		if (!newName.trim() || exists) return;
		value = store.addKind(newName, newValueType, newNeedsAbout).id;
		cancel();
	}

	function cancel() {
		adding = false;
		newName = '';
		newValueType = 'none';
		newNeedsAbout = false;
	}
</script>

<fieldset class="kinds" class:invalid aria-describedby="kind-error">
	<div class="legend-row">
		<legend class="label">Kind</legend>
		{#if subjectTypeId && hiddenCount > 0}
			<button type="button" class="button quiet small" onclick={() => (showAll = !showAll)}>
				{showAll ? `Only ${store.typeName(subjectTypeId)} Kinds` : `Show all (${hiddenCount} more)`}
			</button>
		{/if}
	</div>

	<div class="chips">
		{#each shown as kind (kind.id)}
			<button
				type="button"
				class="kind"
				class:muted={!fits(kind)}
				aria-pressed={kind.id === value}
				title={kind.description}
				onclick={() => (value = kind.id === value ? null : kind.id)}
			>
				{kind.name}
			</button>
		{/each}
		{#if !adding}
			<button type="button" class="kind add" onclick={openAdd}>+ Add Kind</button>
		{/if}
	</div>
</fieldset>

{#if adding}
	<!-- Enter in the name field adds the Kind instead of saving the fact. -->
	<div class="add-kind" role="group" aria-label="Add a Kind">
		<div class="field">
			<label class="label" for="new-kind">New Kind</label>
			<input
				id="new-kind"
				class="input"
				bind:this={nameInput}
				bind:value={newName}
				aria-invalid={!!exists}
				aria-describedby="new-kind-check"
				autocomplete="off"
				onkeydown={(e) => {
					if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
						e.preventDefault();
						add();
					}
				}}
			/>
			<div id="new-kind-check" aria-live="polite">
				{#if exists}
					<p class="error">
						“{exists.name}” already exists.
						<button
							type="button"
							class="link"
							onclick={() => {
								value = exists.id;
								cancel();
							}}
						>
							Use it
						</button>
					</p>
				{:else if near.length}
					<p class="hint">
						Close to:
						{#each near as k, i (k.id)}
							{#if i > 0},
							{/if}<button
								type="button"
								class="link"
								onclick={() => {
									value = k.id;
									cancel();
								}}
							>
								{k.name}
							</button>
						{/each}
					</p>
				{/if}
			</div>
		</div>

		<div class="row">
			<div class="field">
				<label class="label" for="new-kind-value">Value field</label>
				<select id="new-kind-value" class="input" bind:value={newValueType}>
					<option value="none">None</option>
					<option value="number">Number</option>
					<option value="text">Text</option>
				</select>
			</div>
			<label class="check">
				<input type="checkbox" bind:checked={newNeedsAbout} />
				Points at another entity
			</label>
		</div>

		<p class="hint">
			Add a description, sentence template and which types it applies to later, from the Kinds list.
		</p>

		<div class="actions">
			<button type="button" class="button" onclick={cancel}>Cancel</button>
			<button
				type="button"
				class="button primary"
				disabled={!newName.trim() || !!exists}
				onclick={add}
			>
				Add Kind
			</button>
		</div>
	</div>
{/if}

<style>
	.kinds {
		border: none;
		margin: 0;
		padding: 0;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.legend-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
		min-height: 32px;
	}

	legend {
		float: left; /* lets the legend sit in a flex row */
		padding: 0;
	}

	.small {
		min-height: 32px;
		padding: 0 8px;
		font-size: var(--text-sm);
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.kind {
		min-height: var(--touch);
		padding: 0 14px;
		border-radius: 999px;
		border: 1px solid var(--line-strong);
		background: var(--paper);
		cursor: pointer;
	}

	.kind[aria-pressed='true'] {
		border-color: var(--ink);
		background: var(--ink);
		color: #fff;
	}

	.kind.muted:not([aria-pressed='true']) {
		border-style: dashed;
		color: var(--ink-soft);
	}

	.kind.add {
		border-style: dashed;
		border-color: var(--ink-faint);
		background: transparent;
		color: var(--ink-soft);
	}

	.kinds.invalid .kind:not(.add) {
		border-color: var(--danger);
	}

	.add-kind {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 16px;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: var(--subtle);
	}

	.add-kind p {
		margin: 0;
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 16px;
	}

	.row .field {
		width: 160px;
	}

	.check {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: var(--touch);
		cursor: pointer;
	}

	.check input {
		width: 20px;
		height: 20px;
		accent-color: var(--accent);
	}

	.link {
		border: none;
		background: none;
		padding: 0;
		color: var(--accent-ink);
		text-decoration: underline;
		cursor: pointer;
	}

	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
	}
</style>
