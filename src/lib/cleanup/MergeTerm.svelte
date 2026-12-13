<!--
	Merges one term into another: everything that uses the first uses the
	second instead, and the first goes away. It shows what will change before
	anything happens (worked out in terms.ts).

	To open it: give it `bind:this={mergeTerm}`, then call
	`mergeTerm.open(list, term)`, with the other term's id if it's known.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import EditDialog from './EditDialog.svelte';
	import type { CleanupStore } from './store.svelte';
	import { mergeTargets, planTermMerge, plural, type Term, type TermList } from './terms';

	type Props = { store: CleanupStore; onmerged: (intoId: string) => void };
	let { store, onmerged }: Props = $props();

	const uid = $props.id();
	let dialog: EditDialog;
	let select: HTMLSelectElement;

	let list = $state<TermList>('tags');
	let term = $state<Term>({ id: '', name: '' });
	let intoId = $state('');
	let mergedInto = '';

	const targets = $derived(mergeTargets(store, list, term));
	const into = $derived(targets.find((t) => t.id === intoId));
	const plan = $derived(into && planTermMerge(store, list, term, into));

	export async function open(inList: TermList, which: Term, into = '') {
		list = inList;
		term = which;
		intoId = into;
		mergedInto = '';
		dialog.open();
		await tick();
		select.focus();
	}

	function merge() {
		if (!into || plan?.blocked) return false;
		mergedInto = into.id;
		store.mergeTerm(list, term.id, into.id);
		return true;
	}
</script>

<EditDialog
	bind:this={dialog}
	title={`Merge ${term.name}`}
	saveLabel="Merge"
	canSave={!!plan && !plan.blocked}
	changed={() => false}
	onsave={merge}
	onclose={() => {
		if (mergedInto) onmerged(mergedInto);
	}}
>
	<div class="field">
		<label class="label" for={`${uid}-into`}>Into</label>
		<select id={`${uid}-into`} class="input" bind:this={select} bind:value={intoId}>
			<option value="" disabled>Pick one</option>
			{#each targets as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
		</select>
	</div>

	{#if plan?.blocked}
		<p class="error">{plan.blocked}</p>
	{:else if plan}
		<div class="result">
			<p class="label">What happens</p>
			<ul>
				<li>{plan.moves}</li>
				<li>{term.name} goes away.</li>
			</ul>
			{#each plan.warnings as warning (warning)}<p class="warn">{warning}</p>{/each}
		</div>

		{#if plan.examples.length}
			<div class="field">
				<p class="label">{plural(plan.changed, 'sentence')} will read differently</p>
				<ul class="examples">
					{#each plan.examples as e, i (i)}
						<li>
							<span class="before"><span class="visually-hidden">Before: </span>{e.before}</span>
							<span><span class="visually-hidden">After: </span>{e.after}</span>
						</li>
					{/each}
				</ul>
				{#if plan.changed > plan.examples.length}
					<p class="hint">And {plan.changed - plan.examples.length} more.</p>
				{/if}
			</div>
		{/if}
	{/if}
</EditDialog>

<style>
	p {
		margin: 0;
	}

	.result {
		padding: 14px 16px;
		border-radius: var(--radius);
		background: var(--canvas);
	}

	.result ul {
		margin: 4px 0 0;
		padding-left: 20px;
	}

	.warn {
		margin-top: 8px;
		font-size: var(--text-sm);
		color: var(--warn-ink);
	}

	.examples {
		list-style: none;
		margin: 0;
		padding: 0;
		border: 1px solid var(--line);
		border-radius: var(--radius);
	}

	.examples li {
		display: flex;
		flex-direction: column;
		padding: 8px 14px;
		overflow-wrap: anywhere;
	}

	.examples li + li {
		border-top: 1px solid var(--line);
	}

	.before {
		color: var(--ink-soft);
		text-decoration: line-through;
	}
</style>
