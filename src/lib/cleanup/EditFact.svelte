<!--
	Edits or deletes a saved fact. Same fields as the entry form, plus its
	chapter and the older fact it replaces, if any. A grouped fact shares its lead's chapter, so it has to leave the
	group before it can move.

	To open it: give it `bind:this={editFact}`, then call `editFact.open(fact)`.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import ConfirmDialog from '#lib/entry/ConfirmDialog.svelte';
	import FactFields from '#lib/entry/FactFields.svelte';
	import type { Fact } from '#lib/entry/types.ts';
	import ChapterSelect from './ChapterSelect.svelte';
	import EditDialog from './EditDialog.svelte';
	import ReplacesFact from './ReplacesFact.svelte';
	import type { CleanupStore } from './store.svelte';

	let { store }: { store: CleanupStore } = $props();

	const uid = $props.id();
	let dialog: EditDialog;
	let confirmDelete = $state<ConfirmDialog>();
	let fields = $state<FactFields>();

	// What's typed. It lives in the store (see factEdit there).
	const edit = $derived(store.factEdit);
	const draft = $derived(edit.draft);
	let before = ''; // the form as it opened, to tell whether anything changed

	const fact = $derived(store.fact(edit.id));
	const lead = $derived(store.fact(draft.leadId));
	const group = $derived(fact ? store.groupOf(fact.id) : []);
	const replacement = $derived(fact && store.replacedBy(fact.id));
	const book = $derived(
		store.books.find((b) => b.id === store.chapters.find((c) => c.id === edit.chapterId)?.bookId)
	);
	// Where the fact sits, for "Last logged". Moved, it goes to the chapter's end.
	const place = $derived({
		chapterId: edit.chapterId,
		sequence: fact && edit.chapterId === fact.chapterId ? fact.sequence : Infinity
	});

	const now = () => JSON.stringify(edit);

	export async function open(toEdit: Fact) {
		Object.assign(store.factEdit, {
			id: toEdit.id,
			draft: store.draftFrom(toEdit),
			chapterId: toEdit.chapterId,
			supersedesId: toEdit.supersedesFactId
		});
		dialog.open();
		await tick(); // let the fields show (they can tidy the draft)
		before = now();
	}

	function save() {
		const ready = fields?.check();
		if (!ready || !fact) return false;
		const id = fact.id;
		store.updateFact(id, {
			...ready.fact,
			parentFactId: draft.leadId,
			chapterId: edit.chapterId,
			supersedesFactId: edit.supersedesId
		});
		void showCard(id);
		return true;
	}

	// If the fact moved, its card did too: scroll there and focus its Edit button.
	async function showCard(id: string) {
		await tick();
		const card = document.getElementById(`fact-${id}`);
		card?.scrollIntoView({ block: 'nearest' });
		card?.querySelector<HTMLElement>('[data-edit]')?.focus({ preventScroll: true });
	}

	function remove() {
		if (fact) store.deleteFact(fact.id);
		dialog.close();
	}
</script>

<EditDialog
	bind:this={dialog}
	title="Edit fact"
	changed={() => now() !== before}
	onsave={save}
	onclose={() => (store.factEdit.id = null)}
>
	{#if fact}
		{#if lead}
			<div class="lead">
				<div>
					<p class="hint">Grouped under</p>
					<p>{store.factSentence(lead)}</p>
				</div>
				<button type="button" class="button" onclick={() => (draft.leadId = null)}>
					Take out of group
				</button>
			</div>
		{/if}

		<div class="field">
			{#if lead}
				<p class="label">Chapter</p>
				<p>{store.chapterName(edit.chapterId)}</p>
			{:else}
				<label class="label" for={`${uid}-chapter`}>Chapter</label>
				<ChapterSelect {store} id={`${uid}-chapter`} bind:value={edit.chapterId} />
				{#if group.length && edit.chapterId !== fact.chapterId}
					<p class="warn">
						{group.length === 1 ? 'The fact' : `The ${group.length} facts`} grouped under it will move
						too.
					</p>
				{/if}
			{/if}
			{#if book?.isReleased}
				<p class="warn">{book.label} is released, so readers will see this change.</p>
			{/if}
		</div>

		<FactFields
			bind:this={fields}
			{store}
			bind:draft={edit.draft}
			{place}
			keepKindId={fact.kindId}
			typeBeforeFact={store.typeBefore(draft.subjectId ?? fact.entityId, fact)}
		/>

		<ReplacesFact
			{store}
			id={`${uid}-replaces`}
			bind:value={edit.supersedesId}
			candidates={store.replaceable(fact.id, draft.subjectId, draft.kindId, place)}
		/>
	{:else if edit.id}
		<p>This fact was deleted on another device.</p>
	{/if}

	{#snippet danger()}
		<button type="button" class="button quiet delete" onclick={() => confirmDelete?.open()}>
			Delete
		</button>
	{/snippet}
</EditDialog>

{#if group.length}
	<ConfirmDialog
		bind:this={confirmDelete}
		title="This fact has others grouped under it"
		stayLabel="OK"
	>
		<p>Delete them or take them out of the group first:</p>
		{#each group as child (child.id)}<p>• {store.factSentence(child)}</p>{/each}
	</ConfirmDialog>
{:else if replacement}
	<ConfirmDialog bind:this={confirmDelete} title="A newer fact replaces this one" stayLabel="OK">
		<p>Edit that fact first, so it no longer replaces this one:</p>
		<p>• {store.factSentence(replacement)} ({store.chapterName(replacement.chapterId)})</p>
	</ConfirmDialog>
{:else}
	<ConfirmDialog
		bind:this={confirmDelete}
		title="Delete this fact?"
		switchLabel="Delete fact"
		stayLabel="Keep it"
		onswitch={remove}
	>
		{#if fact}
			<p>{store.factSentence(fact)}</p>
			{#if store.names.some((n) => n.factId === fact.id)}
				<p>The name it added is deleted too.</p>
			{:else if store.keepsType(fact)}
				<p>The type it recorded stays, as the subject’s first type.</p>
			{:else if store.typeReveals.some((t) => t.factId === fact.id)}
				<p>The type change it recorded is undone too.</p>
			{/if}
		{/if}
	</ConfirmDialog>
{/if}

<style>
	p {
		margin: 0;
	}

	.lead {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 12px 14px;
		border-left: 4px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--subtle);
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
