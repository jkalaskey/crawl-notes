<!--
	A small panel for adding a new taxonomy term by name: a type or a
	sub-type. It checks the name against the existing terms it's given: an
	exact match (ignoring capitals and spaces) can't be added again and
	offers "Use it"; close spellings are listed so you can pick one instead.

	Enter adds, Escape cancels. Enter doesn't submit the surrounding form.
-->
<script lang="ts">
	import { nearMatches, normalizeName } from './similar';

	type Props = {
		id: string; // for the text field, unique on the page
		label: string; // "New type", "New sub-type for Item"
		action: string; // the add button's text: "Add type"
		existing: { id: string; name: string }[];
		onadd: (name: string) => void;
		onuse: (id: string) => void; // picked an existing term instead
		oncancel: () => void;
	};

	let { id, label, action, existing, onadd, onuse, oncancel }: Props = $props();

	let name = $state('');
	let input = $state<HTMLInputElement>();

	// Focus the field as soon as the panel opens.
	$effect(() => input?.focus());

	const exists = $derived(
		existing.find((t) => normalizeName(t.name) === normalizeName(name)) ?? null
	);
	const near = $derived(name.trim() ? nearMatches(name, existing).slice(0, 3) : []);

	function add() {
		if (!name.trim() || exists) return;
		onadd(name.trim());
	}
</script>

<div class="panel" role="group" aria-label={label}>
	<div class="field">
		<label class="label" for={id}>{label}</label>
		<input
			{id}
			class="input"
			bind:this={input}
			bind:value={name}
			aria-invalid={!!exists}
			aria-describedby={`${id}-check`}
			autocomplete="off"
			onkeydown={(e) => {
				if (e.key === 'Enter') {
					e.preventDefault();
					add();
				}
				if (e.key === 'Escape') oncancel();
			}}
		/>
		<div id={`${id}-check`} aria-live="polite">
			{#if exists}
				<p class="error">
					“{exists.name}” already exists.
					<button type="button" class="link" onclick={() => onuse(exists.id)}>Use it</button>
				</p>
			{:else if near.length}
				<p class="warn">
					Close to:
					{#each near as t, i (t.id)}
						{#if i > 0},
						{/if}<button type="button" class="link" onclick={() => onuse(t.id)}>{t.name}</button>
					{/each}
				</p>
			{/if}
		</div>
	</div>
	<div class="actions">
		<button type="button" class="button" onclick={oncancel}>Cancel</button>
		<button type="button" class="button primary" disabled={!name.trim() || !!exists} onclick={add}>
			{action}
		</button>
	</div>
</div>

<style>
	.panel {
		display: flex;
		flex-direction: column;
		gap: 12px;
		margin-top: 4px;
		padding: 16px;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: var(--subtle);
	}

	p {
		margin: 0;
	}

	.warn {
		font-size: var(--text-sm);
		color: var(--warn-ink);
	}

	.link {
		border: none;
		background: none;
		padding: 0;
		color: var(--accent-ink);
		font: inherit;
		text-decoration: underline;
		cursor: pointer;
	}

	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
	}
</style>
