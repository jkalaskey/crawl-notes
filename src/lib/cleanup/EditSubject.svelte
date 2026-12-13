<!--
	Edits a subject itself: its first name and type (the ones given when it was
	added) and the private label and notes. Names and types it got later came
	from facts, so those are changed by editing the fact. A subject that isn't
	in any fact can be deleted.

	To open it: give it `bind:this={editSubject}`, then call `editSubject.open()`.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import ConfirmDialog from '#lib/entry/ConfirmDialog.svelte';
	import type { Entity } from '#lib/entry/types.ts';
	import ChapterSelect from './ChapterSelect.svelte';
	import EditDialog from './EditDialog.svelte';
	import type { CleanupStore, SubjectEdit } from './store.svelte';

	let { store, entity }: { store: CleanupStore; entity: Entity } = $props();

	const uid = $props.id();
	let dialog: EditDialog;
	let confirmDelete = $state<ConfirmDialog>();
	let chapterField = $state<HTMLDivElement>();
	let nameInput = $state<HTMLInputElement>();
	let attempted = $state(false);
	let before = ''; // the form as it opened, to tell whether anything changed

	// Filled in by open().
	let edit = $state<SubjectEdit>({
		name: '',
		displayNameId: '',
		chapterId: '',
		typeId: '',
		subtypeId: null,
		internalName: '',
		notes: ''
	});

	const names = $derived(store.namesOf(entity.id));
	const firstName = $derived(store.firstName(entity.id));
	const firstType = $derived(store.firstType(entity.id));
	const subtypes = $derived(store.subtypesOf(edit.typeId));
	const typeChanged = $derived(store.typesOf(entity.id).length > 1);
	const nameMissing = $derived(attempted && !edit.name.trim());

	// Facts that would come before the subject does.
	const tooEarly = $derived(
		store.facts.filter(
			(f) =>
				(f.entityId === entity.id || f.relatedEntityId === entity.id) &&
				store.position(f.chapterId) < store.position(edit.chapterId)
		).length
	);

	// A type it changes to later has to come after its first one.
	const typeClash = $derived(
		firstType && edit.chapterId !== firstName?.chapterId
			? store
					.typesOf(entity.id)
					.find((t) => t.factId && store.position(t.chapterId) <= store.position(edit.chapterId))
			: undefined
	);

	export async function open() {
		attempted = false;
		edit = {
			name: firstName?.name ?? entity.name,
			displayNameId: (names.find((n) => n.isDisplay) ?? names.at(-1))?.id ?? '',
			chapterId: firstName?.chapterId ?? entity.firstChapterId ?? '',
			typeId: firstType?.typeId ?? entity.typeId,
			subtypeId: firstType?.subtypeId ?? null,
			internalName: entity.internalName ?? '',
			notes: entity.notes ?? ''
		};
		before = JSON.stringify(edit);
		dialog.open();
		await tick();
		nameInput?.focus();
	}

	function save() {
		attempted = true;
		if (!edit.name.trim()) {
			nameInput?.focus();
			return false;
		}
		if (typeClash) {
			chapterField?.querySelector('select')?.focus();
			return false;
		}
		store.updateSubject(entity.id, edit);
		return true;
	}

	function remove() {
		const id = entity.id;
		dialog.close();
		// Leave the page first, so it doesn't show a subject that's gone.
		void goto('/search').finally(() => store.deleteSubject(id));
	}
</script>

<EditDialog
	bind:this={dialog}
	title="Edit subject"
	changed={() => JSON.stringify(edit) !== before}
	onsave={save}
>
	<div class="field">
		<label class="label" for={`${uid}-name`}>{names.length > 1 ? 'First name' : 'Name'}</label>
		<input
			id={`${uid}-name`}
			class="input"
			bind:this={nameInput}
			bind:value={edit.name}
			aria-invalid={nameMissing}
			autocomplete="off"
		/>
		{#if nameMissing}<p class="error">Enter a name.</p>{/if}
	</div>

	{#if names.length > 1}
		<div class="field">
			<label class="label" for={`${uid}-display`}>Name to show in this tool</label>
			<select id={`${uid}-display`} class="input" bind:value={edit.displayNameId}>
				{#each names as n (n.id)}
					<option value={n.id}>{n.id === firstName?.id ? edit.name : n.name}</option>
				{/each}
			</select>
		</div>
	{/if}

	<div class="field" bind:this={chapterField}>
		<label class="label" for={`${uid}-chapter`}>First appears in</label>
		<ChapterSelect {store} id={`${uid}-chapter`} bind:value={edit.chapterId} />
		{#if typeClash}
			<p class="error">
				A fact changes its type in {store.chapterName(typeClash.chapterId)}. Pick an earlier
				chapter, or move that fact first.
			</p>
		{:else if tooEarly}
			<p class="warn">
				{tooEarly === 1 ? '1 fact that involves it is' : `${tooEarly} facts that involve it are`} in earlier
				chapters.
			</p>
		{/if}
	</div>

	{#if firstType}
		<div class="pair">
			<div class="field">
				<label class="label" for={`${uid}-type`}>{typeChanged ? 'First type' : 'Type'}</label>
				<select
					id={`${uid}-type`}
					class="input"
					bind:value={edit.typeId}
					onchange={() => (edit.subtypeId = null)}
				>
					{#each store.entityTypes as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
				</select>
			</div>
			{#if subtypes.length}
				<div class="field">
					<label class="label" for={`${uid}-subtype`}>
						{typeChanged ? 'First sub-type' : 'Sub-type'} <span class="optional">(optional)</span>
					</label>
					<select id={`${uid}-subtype`} class="input" bind:value={edit.subtypeId}>
						<option value={null}>None</option>
						{#each subtypes as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
					</select>
				</div>
			{/if}
		</div>
	{/if}

	<div class="field">
		<label class="label" for={`${uid}-label`}>
			Private label <span class="optional">(optional)</span>
		</label>
		<input id={`${uid}-label`} class="input" bind:value={edit.internalName} autocomplete="off" />
	</div>

	<div class="field">
		<label class="label" for={`${uid}-notes`}>
			Private notes <span class="optional">(optional)</span>
		</label>
		<textarea id={`${uid}-notes`} class="input" rows="3" bind:value={edit.notes}></textarea>
	</div>

	{#snippet danger()}
		{#if !store.isInFacts(entity.id)}
			<button type="button" class="button quiet delete" onclick={() => confirmDelete?.open()}>
				Delete
			</button>
		{/if}
	{/snippet}
</EditDialog>

<ConfirmDialog
	bind:this={confirmDelete}
	title="Delete this subject?"
	switchLabel="Delete subject"
	stayLabel="Keep it"
	onswitch={remove}
>
	<p>{entity.name} isn’t in any facts.</p>
</ConfirmDialog>

<style>
	p {
		margin: 0;
	}

	.pair {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		gap: var(--gap);
	}

	.warn {
		font-size: var(--text-sm);
		color: var(--warn-ink);
	}

	.delete {
		margin-left: -16px;
		color: var(--danger);
	}
</style>
