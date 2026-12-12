<!--
	Picks the fact's Kind. Only Kinds that apply to the subject's type are
	shown. The Kinds are one Tab stop; the arrow keys move between them.
	"Edit list" changes which Kinds apply to that type. "+ Add Kind"
	adds a new one for that type, and warns about names close to existing Kinds.

	For a saved fact (`keepId`), only its Kind shows until "Change" is pressed:
	most edits are to the text, and the full list would push it off a phone's
	screen.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import { nearMatches, normalizeName } from './similar';
	import type { EntryStore } from './store.svelte';
	import type { Kind, ValueType } from './types';

	type Props = {
		store: EntryStore;
		value: string | null;
		subjectTypeId: string;
		keepId?: string | null; // always offered: the Kind of the fact being edited
		invalid?: boolean;
	};

	let {
		store,
		value = $bindable(),
		subjectTypeId,
		keepId = null,
		invalid = false
	}: Props = $props();

	const uid = $props.id(); // unique, so two pickers can share a page
	const offered = (kind: Kind) => kind.id === keepId || store.kindFits(kind, subjectTypeId);

	// Only matters for a saved fact: whether "Change" has been pressed.
	let opened = $state(false);
	const collapsed = $derived(!opened && keepId !== null && value === keepId);

	async function expand() {
		opened = true;
		await tick(); // wait for the list to show
		chipsEl?.querySelector<HTMLElement>('input:checked')?.focus();
	}

	let editing = $state(false);
	let adding = $state(false);
	let newName = $state('');
	let newValueType = $state<ValueType>('none');
	let newNeedsAbout = $state(false);
	let nameInput = $state<HTMLInputElement>();
	let addButton = $state<HTMLButtonElement>();
	let chipsEl = $state<HTMLDivElement>();
	// Set when a tap starts on the already-picked Kind, so the tap unpicks it.
	// (A radio button can't be unpicked on its own.)
	let unpickId: string | null = null;

	const typeName = $derived(store.typeName(subjectTypeId));
	const shown = $derived(store.kinds.filter(offered));
	const picked = $derived(store.kind(value));

	// A Kind that doesn't apply to a new subject's type is unpicked.
	$effect(() => {
		const picked = store.kind(value);
		if (picked && !offered(picked)) value = null;
	});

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
		use(store.addKind(newName, newValueType, newNeedsAbout, subjectTypeId).id);
	}

	// Picks a Kind from the Add Kind panel (new, or an existing one offered there).
	function use(id: string) {
		value = id;
		close('picked');
	}

	// Closes the Add Kind panel and puts keyboard focus back in the Kind list:
	// on the Kind just picked, or on "+ Add Kind" after Cancel.
	async function close(focus: 'picked' | 'add') {
		adding = false;
		newName = '';
		newValueType = 'none';
		newNeedsAbout = false;
		await tick(); // wait for the list to show again
		if (focus === 'picked') chipsEl?.querySelector<HTMLElement>('input:checked')?.focus();
		else addButton?.focus();
	}
</script>

<fieldset class="kinds" class:invalid aria-describedby="kind-error">
	<div class="legend-row">
		<legend class="label">Kind</legend>
		{#if collapsed}
			<button type="button" class="button quiet small" onclick={expand}>Change</button>
		{:else}
			<button type="button" class="button quiet small" onclick={() => (editing = !editing)}>
				{editing ? 'Done' : 'Edit list'}
			</button>
		{/if}
	</div>

	{#if collapsed}
		<p class="current">{picked?.name}</p>
	{:else if editing}
		<p class="editing-title">Kinds for {typeName}</p>
		<div class="chips">
			{#each store.kinds as kind (kind.id)}
				<label class="kind toggle">
					<input
						type="checkbox"
						checked={store.kindFits(kind, subjectTypeId)}
						disabled={store.isOnlyType(kind, subjectTypeId)}
						onchange={(e) => store.setKindForType(kind.id, subjectTypeId, e.currentTarget.checked)}
					/>
					{kind.name}
				</label>
			{/each}
		</div>
	{:else}
		<!-- Radio buttons styled as chips: Tab enters the list once, the arrow
		     keys move through it and pick as they go, Tab leaves. -->
		<div class="chips" bind:this={chipsEl}>
			{#each shown as kind (kind.id)}
				<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
				<label
					class="kind"
					title={kind.description}
					onpointerdown={() => (unpickId = kind.id === value ? kind.id : null)}
				>
					<input
						type="radio"
						name={`${uid}-kind`}
						value={kind.id}
						bind:group={value}
						onclick={() => {
							// Tapping the picked Kind again unpicks it.
							if (unpickId === kind.id) value = null;
							unpickId = null;
						}}
						onkeydown={(e) => {
							// Enter would submit the form. Ctrl+Enter still saves.
							if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) e.preventDefault();
						}}
					/>
					{kind.name}
				</label>
			{/each}
			{#if !adding}
				<button type="button" class="kind add" bind:this={addButton} onclick={openAdd}>
					+ Add Kind
				</button>
			{/if}
		</div>
		<!-- The picked Kind's description. Arrowing through the Kinds previews each one. -->
		<div class="kind-description" aria-live="polite">
			{#if picked?.description}
				<p class="hint">{picked.description}</p>
			{/if}
		</div>
	{/if}
</fieldset>

{#if adding}
	<!-- Enter in the name field adds the Kind instead of saving the fact.
	     Escape anywhere in the panel cancels it. -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<div
		class="add-kind"
		role="group"
		aria-label="Add a Kind"
		onkeydown={(e) => {
			if (e.key === 'Escape') {
				e.preventDefault();
				close('add');
			}
		}}
	>
		<div class="field">
			<label class="label" for={`${uid}-new`}>New Kind</label>
			<input
				id={`${uid}-new`}
				class="input"
				bind:this={nameInput}
				bind:value={newName}
				aria-invalid={!!exists}
				aria-describedby={`${uid}-new-check`}
				autocomplete="off"
				onkeydown={(e) => {
					if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
						e.preventDefault();
						add();
					}
				}}
			/>
			<div id={`${uid}-new-check`} aria-live="polite">
				{#if exists}
					<p class="error">
						“{exists.name}” already exists.
						<button type="button" class="link" onclick={() => use(exists.id)}> Use it </button>
					</p>
				{:else if near.length}
					<p class="hint">
						Close to:
						{#each near as k, i (k.id)}
							{#if i > 0},
							{/if}<button type="button" class="link" onclick={() => use(k.id)}>
								{k.name}
							</button>
						{/each}
					</p>
				{/if}
			</div>
		</div>

		<div class="row">
			<div class="field">
				<label class="label" for={`${uid}-new-value`}>Value field</label>
				<select id={`${uid}-new-value`} class="input" bind:value={newValueType}>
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

		<div class="actions">
			<button type="button" class="button" onclick={() => close('add')}>Cancel</button>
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

	.current {
		margin: -6px 0 0;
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
		position: relative;
		display: inline-flex;
		align-items: center;
		box-sizing: border-box;
		min-height: var(--touch);
		padding: 0 14px;
		border-radius: 999px;
		border: 1px solid var(--line-strong);
		background: var(--paper);
		cursor: pointer;
	}

	/* The radio dot is hidden but still takes focus and arrow keys;
	   the chip around it shows the picked state and the focus ring. */
	.kind input[type='radio'] {
		position: absolute;
		opacity: 0;
		width: 1px;
		height: 1px;
		margin: 0;
	}

	.kind:has(input[type='radio']:checked) {
		border-color: var(--ink);
		background: var(--ink);
		color: #fff;
	}

	.kind:has(input[type='radio']:focus-visible) {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	/* The box stays when nothing is picked (so screen readers hear the change),
	   so it cancels the fieldset's gap and the text brings its own spacing. */
	.kind-description {
		margin-top: -8px;
	}

	.kind-description p {
		margin: 8px 0 0;
	}

	.editing-title {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}

	.kind.toggle {
		gap: 8px;
	}

	.kind.toggle:has(input:checked) {
		border-color: var(--ink);
	}

	.kind.toggle input {
		width: 18px;
		height: 18px;
		margin: 0;
		accent-color: var(--ink);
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
