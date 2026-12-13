<!--
	Merges two subjects that turned out to be the same one. Pick the other
	subject, then which of the two to keep. It lists everything that will move
	before anything happens (worked out in mergeSubjects.ts).

	To open it: give it `bind:this={merge}`, then call `merge.open()`.
-->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import EntityPicker from '#lib/entry/EntityPicker.svelte';
	import type { Entity, Fact, SubjectName } from '#lib/entry/types.ts';
	import EditDialog from './EditDialog.svelte';
	import FactCard from './FactCard.svelte';
	import { earlyFacts, planSubjectMerge, type MergeChoices } from './mergeSubjects';
	import { closeNames } from './search';
	import type { CleanupStore } from './store.svelte';
	import { plural } from './terms';

	type Props = { store: CleanupStore; entity: Entity; onedit: (fact: Fact) => void };
	let { store, entity, onedit }: Props = $props();

	const uid = $props.id();
	let dialog: EditDialog;

	let otherId = $state<string | null>(null);
	let keepId = $state('');
	let choices = $state<MergeChoices>({ names: {}, types: {} });

	const other = $derived(store.entity(otherId));
	const into = $derived(other && keepId === other.id ? other : entity);
	const from = $derived(into === entity ? other : entity);
	const plan = $derived(from && planSubjectMerge(store, from, into));
	const blocked = $derived(!!plan && (plan.between.length > 0 || plan.clashes.length > 0));
	const early = $derived(from && plan ? earlyFacts(store, plan, choices, from, into).length : 0);

	// Subjects with a name close to this one's: the likeliest duplicates.
	const closest = $derived(
		closeNames(
			entity.name,
			store.entities.filter((e) => e.id !== entity.id)
		)
			.slice(0, 3)
			.map((e) => e.id)
	);

	const involved = (id: string) =>
		store.facts.filter((f) => f.entityId === id || f.relatedEntityId === id).length;
	const nameType = (id: string) => store.nameTypes.find((t) => t.id === id);

	export async function open() {
		otherId = null;
		dialog.open();
		await tick();
		document.getElementById(`${uid}-other`)?.focus();
	}

	// With the other one picked, start on keeping whichever has more facts.
	$effect(() => {
		const id = otherId;
		// untrack: only run for a new pick, not when a fact is edited from here.
		if (id) keepId = untrack(() => (involved(entity.id) > involved(id) ? entity.id : id));
	});

	// The choices start over whenever the two, or which one is kept, change.
	$effect(() => {
		if (plan) choices = plan.defaults;
	});

	// Whether readers would see a kept name as the subject's newest main name.
	function becomesMain(name: SubjectName) {
		if (!nameType(choices.names[name.id])?.isMainName) return false;
		const mains = store.namesOf(into.id).filter((n) => nameType(n.nameTypeId)?.isMainName);
		return mains.every((n) => store.position(n.chapterId) < store.position(name.chapterId));
	}

	// "3 facts about [name] and 1 that mentions it"
	function movingFacts(name: string, about: number, mentions: number) {
		const mention = mentions === 1 ? 'mentions' : 'mention';
		if (!about) return `${plural(mentions, 'fact')} that ${mention} ${name}`;
		const also = mentions ? ` and ${mentions} that ${mention} it` : '';
		return `${plural(about, 'fact')} about ${name}${also}`;
	}

	// "private label and notes", or whichever of the two it has
	const privateParts = (e: Entity) =>
		`private ${[e.internalName && 'label', e.notes && 'notes'].filter(Boolean).join(' and ')}`;

	function merge() {
		if (!from || blocked) return false;
		const [fromId, intoId] = [from.id, into.id];
		const chosen = $state.snapshot(choices);
		// Leave the page first if it's the one going away.
		if (fromId === entity.id) {
			void goto(`/subjects/${intoId}`).finally(() => store.mergeSubjects(fromId, intoId, chosen));
		} else store.mergeSubjects(fromId, intoId, chosen);
		return true;
	}
</script>

<EditDialog
	bind:this={dialog}
	title={`Merge ${entity.name}`}
	saveLabel="Merge"
	canSave={!!plan && !blocked}
	changed={() => false}
	onsave={merge}
>
	<div class="field">
		<EntityPicker
			{store}
			id={`${uid}-other`}
			label="Same as"
			bind:value={otherId}
			excludeId={entity.id}
			canCreate={false}
			firstIds={closest}
		/>
	</div>

	{#if other && from && plan}
		<fieldset>
			<legend class="label">Keep</legend>
			<div class="keep">
				{#each [entity, other] as e (e.id)}
					<label class="option">
						<input type="radio" name={`${uid}-keep`} value={e.id} bind:group={keepId} />
						<span>
							<strong>{e.name}</strong>
							<small>{store.typeLabel(e)} · {plural(involved(e.id), 'fact')}</small>
						</span>
					</label>
				{/each}
			</div>
		</fieldset>

		{#if plan.between.length}
			<div class="problem">
				<p class="error">
					{plan.between.length === 1
						? 'A fact links these two. Edit or delete it first, because a subject can’t point at itself.'
						: 'Facts link these two. Edit or delete them first, because a subject can’t point at itself.'}
				</p>
				{#each plan.between as fact (fact.id)}
					<FactCard {store} {fact} pageId={entity.id} showChapter {onedit} />
				{/each}
			</div>
		{/if}
		{#if plan.clashes.length}
			<p class="error">
				Facts change the type of both in {store.chapterName(plan.clashes[0])}. Delete one of them
				first.
			</p>
		{/if}

		{#if !blocked}
			{#each plan.names as name (name.id)}
				<div class="field">
					<label class="label" for={`${uid}-${name.id}`}>
						The name “{name.name}”
						<span class="optional">from {store.chapterName(name.chapterId)}</span>
					</label>
					<select id={`${uid}-${name.id}`} class="input" bind:value={choices.names[name.id]}>
						{#each store.nameTypes as t (t.id)}<option value={t.id}>Keep as {t.name}</option>{/each}
						<option value="">Don’t keep it</option>
					</select>
					{#if becomesMain(name)}
						<p class="warn">
							Readers will see it as the main name from {store.chapterName(name.chapterId)} on.
						</p>
					{/if}
				</div>
			{/each}
			{#each plan.types as type (type.chapterId)}
				<div class="field">
					<label class="label" for={`${uid}-${type.chapterId}`}>
						The type {store.typeLabel(type)}
						<span class="optional">from {store.chapterName(type.chapterId)}</span>
					</label>
					<select
						id={`${uid}-${type.chapterId}`}
						class="input"
						bind:value={choices.types[type.chapterId]}
					>
						<option value={true}>Keep it</option>
						<option value={false}>Don’t keep it</option>
					</select>
				</div>
			{/each}

			<div class="result">
				<p class="label">What happens</p>
				<ul>
					{#if plan.about.length || plan.mentions.length}
						<li>
							{movingFacts(from.name, plan.about.length, plan.mentions.length)} will move to {into.name}.
						</li>
					{/if}
					{#if from.notes || from.internalName}
						<li>Its {privateParts(from)} will be added to {into.name}.</li>
					{/if}
					<li>{from.name} goes away.</li>
				</ul>
				{#if early}
					<p class="warn">
						{plural(early, 'fact')} would come before {into.name} first appears. Keep the name to avoid
						that.
					</p>
				{/if}
			</div>
		{/if}
	{/if}
</EditDialog>

<style>
	p {
		margin: 0;
	}

	fieldset {
		margin: 0;
		padding: 0;
		border: none;
	}

	legend {
		margin-bottom: 6px;
		padding: 0;
	}

	.keep {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 8px;
	}

	/* Radio buttons drawn as cards. */
	.option {
		position: relative;
	}

	.option input {
		position: absolute;
		inset: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.option span {
		display: flex;
		flex-direction: column;
		justify-content: center;
		min-height: 60px;
		height: 100%;
		box-sizing: border-box;
		padding: 8px 14px;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		overflow-wrap: anywhere;
	}

	.option strong {
		font-weight: 500;
	}

	.option small {
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}

	.option input:checked + span {
		border-color: var(--ink);
		box-shadow: inset 0 0 0 1px var(--ink);
	}

	.option input:focus-visible + span {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.problem {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.result {
		padding: 14px 16px;
		border-radius: var(--radius);
		background: var(--canvas);
	}

	ul {
		margin: 4px 0 0;
		padding-left: 20px;
	}

	.warn {
		font-size: var(--text-sm);
		color: var(--warn-ink);
	}

	.result .warn {
		margin-top: 8px;
	}
</style>
