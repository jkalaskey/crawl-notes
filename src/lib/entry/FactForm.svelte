<!--
	The fact entry form. The book and chapter sit at the top (every fact
	goes into that chapter), then the fact's fields (FactFields.svelte).

	Saving keeps the subject (the next fact is often about the same one)
	and clears everything else. Ctrl+Enter (Cmd+Enter on a Mac) saves.

	What's typed lives in the store (`factDraft`), so a half-filled fact is
	still here after a visit to the New subject screen.
-->
<script lang="ts">
	import ChapterBar from './ChapterBar.svelte';
	import FactFields from './FactFields.svelte';
	import type { EntryStore } from './store.svelte';

	type Props = {
		store: EntryStore;
		leadId: string | null; // set when adding a fact grouped under a lead fact
		leadText: string;
	};

	let { store, leadId = $bindable(), leadText }: Props = $props();

	let fields: FactFields;
	let savedMessage = $state('');

	// The save bar's height, shared as a CSS variable so a field reached with
	// Tab scrolls clear of it (see scroll-padding in entry.css).
	let saveBarHeight = $state(0);
	$effect(() => {
		const root = document.documentElement.style;
		root.setProperty('--save-bar-height', `${saveBarHeight}px`);
		return () => root.removeProperty('--save-bar-height');
	});

	function save(event?: SubmitEvent) {
		event?.preventDefault();
		const ready = fields.check();
		if (!ready) return;

		store.saveFact({ ...ready.fact, parentFactId: leadId });
		savedMessage = `Saved: ${ready.text}`;
		store.clearFactDraft();
		// Back to the top: the next fact starts with its Kind.
		fields.focusField('kind');
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
			event.preventDefault();
			save();
		}
	}
</script>

<div class="card">
	<!-- Outside the <form>: the chapter picker has a small form of its own. -->
	<div class="chapter-bar">
		<ChapterBar />
	</div>

	<!-- The keydown listener catches Ctrl+Enter from any field inside the form. -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<form class="form" onsubmit={save} {onkeydown} novalidate aria-label="New fact">
		{#if leadId}
			<div class="group-banner">
				<div>
					<p class="hint">Adding a related fact under</p>
					<p class="lead-text">{leadText}</p>
				</div>
				<button type="button" class="button" onclick={() => (leadId = null)}>Done</button>
			</div>
		{/if}

		<!-- What's typed lives in the store, so it outlasts this page. The two
		     functions read it and replace it. -->
		<FactFields
			{store}
			bind:draft={() => store.factDraft, (draft) => (store.factDraft = draft)}
			bind:this={fields}
		/>

		<div class="save-bar" bind:clientHeight={saveBarHeight}>
			<p class="visually-hidden" role="status">{savedMessage}</p>
			<button type="submit" class="button primary save">
				{leadId ? 'Save related fact' : 'Save fact'}
			</button>
		</div>
	</form>
</div>

<style>
	.chapter-bar {
		margin-bottom: 20px;
		padding-bottom: 16px;
		border-bottom: 1px solid var(--line);
	}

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

	/* The save button stays in thumb reach at the bottom of a phone screen. */
	.save-bar {
		position: sticky;
		bottom: 0;
		z-index: 10;
		display: flex;
		align-items: center;
		justify-content: flex-end;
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

		.save {
			flex: 1;
			min-height: 52px;
		}
	}
</style>
