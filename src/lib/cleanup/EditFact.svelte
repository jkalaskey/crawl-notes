<!--
	Edits or deletes a saved fact. Same fields as the entry form, plus its
	chapter. A grouped fact shares its lead's chapter, so it has to leave the
	group before it can move.

	To open it: give it `bind:this={editFact}`, then call `editFact.open(fact)`.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import ConfirmDialog from '#lib/entry/ConfirmDialog.svelte';
	import FactFields from '#lib/entry/FactFields.svelte';
	import { emptyFactDraft } from '#lib/entry/store.svelte.ts';
	import type { Fact } from '#lib/entry/types.ts';
	import ChapterSelect from './ChapterSelect.svelte';
	import EditDialog from './EditDialog.svelte';
	import type { CleanupStore } from './store.svelte';

	let { store }: { store: CleanupStore } = $props();

	const uid = $props.id();
	let dialog: EditDialog;
	let confirmDelete = $state<ConfirmDialog>();
	let fields = $state<FactFields>();

	let factId = $state<string | null>(null);
	let draft = $state(emptyFactDraft());
	let chapterId = $state('');
	let before = ''; // the form as it opened, to tell whether anything changed

	const fact = $derived(store.fact(factId));
	const lead = $derived(store.fact(draft.leadId));
	const group = $derived(fact ? store.groupOf(fact.id) : []);
	const book = $derived(
		store.books.find((b) => b.id === store.chapters.find((c) => c.id === chapterId)?.bookId)
	);
	// Where the fact sits, for "Last logged". Moved, it goes to the chapter's end.
	const place = $derived({
		chapterId,
		sequence: fact && chapterId === fact.chapterId ? fact.sequence : Infinity
	});

	const now = () => JSON.stringify([draft, chapterId]);

	export async function open(toEdit: Fact) {
		factId = toEdit.id;
		draft = store.draftFrom(toEdit);
		chapterId = toEdit.chapterId;
		dialog.open();
		await tick(); // let the fields show (they can tidy the draft)
		before = now();
	}

	function save() {
		const ready = fields?.check();
		if (!ready || !factId) return false;
		const id = factId;
		store.updateFact(id, { ...ready.fact, parentFactId: draft.leadId }, chapterId);
		void showCard(id);
		return true;
	}

	// If the fact moved, its card did too: scroll there and focus its Edit button.
	async function showCard(id: string) {
		await tick();
		const card = document.getElementById(`fact-${id}`);
		card?.scrollIntoView({ block: 'nearest' });
		card?.querySelector('button')?.focus({ preventScroll: true });
	}

	function remove() {
		if (factId) store.deleteFact(factId);
		dialog.close();
	}
</script>

<EditDialog
	bind:this={dialog}
	title="Edit fact"
	changed={() => now() !== before}
	onsave={save}
	onclose={() => (factId = null)}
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
				<p>{store.chapterName(chapterId)}</p>
			{:else}
				<label class="label" for={`${uid}-chapter`}>Chapter</label>
				<ChapterSelect {store} id={`${uid}-chapter`} bind:value={chapterId} />
				{#if group.length && chapterId !== fact.chapterId}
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
			{draft}
			{place}
			keepKindId={fact.kindId}
			typeBeforeFact={store.typeBefore(draft.subjectId ?? fact.entityId, fact)}
		/>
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
