<!--
	Fact entry (Phase 3a prototype): placeholder data, nothing is saved to
	the database. See src/lib/entry/ for the pieces.
-->
<script lang="ts">
	import ChapterList from '#lib/entry/ChapterList.svelte';
	import FactForm from '#lib/entry/FactForm.svelte';
	import { getEntryStore } from '#lib/entry/store.svelte.ts';
	import type { Fact } from '#lib/entry/types.ts';

	const store = getEntryStore();

	// `draft.leadId` is the lead fact, while adding facts grouped under it.
	const draft = $derived(store.factDraft);
	const lead = $derived(store.facts.find((f) => f.id === draft.leadId) ?? null);

	// A lead fact lives in one chapter. Moving to another chapter ends the group.
	$effect(() => {
		if (lead && lead.chapterId !== store.chapterId) draft.leadId = null;
	});

	function relate(fact: Fact) {
		draft.leadId = fact.id;
		// A related fact is often about someone else, so start at the subject.
		document.querySelector<HTMLElement>('[data-field="subject"] :is(input, button)')?.focus();
	}
</script>

<svelte:head>
	<title>Fact entry · Crawl Notes</title>
</svelte:head>

<main class="layout">
	<div class="form-column">
		<FactForm {store} bind:leadId={draft.leadId} leadText={lead ? store.factSentence(lead) : ''} />
	</div>

	<div class="list-column">
		<ChapterList {store} leadId={draft.leadId} onrelate={relate} />

		<!-- Prototype only. Goes away in Phase 3b. -->
		<details class="prototype">
			<summary>Prototype controls</summary>
			<label class="check">
				<input
					type="checkbox"
					checked={store.offline}
					onchange={(e) => store.setOffline(e.currentTarget.checked)}
				/>
				Pretend the connection is down
			</label>
			<p class="hint">
				New saves stay “Not synced” until you turn this off, then they retry. Placeholder data
				resets when the page reloads; the book and chapter don't.
			</p>
		</details>
	</div>
</main>

<style>
	.layout {
		max-width: 1280px;
		margin: 0 auto;
		padding: 24px 32px 48px;
		box-sizing: border-box;
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 24px;
	}

	/* Side by side when both fit, the list drops below the form when they don't. */
	.form-column {
		flex: 999 1 560px;
		min-width: 0;
	}

	.list-column {
		flex: 1 1 320px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.prototype {
		padding: 12px 16px;
		border: 1px dashed var(--line-strong);
		border-radius: var(--radius);
		font-size: var(--text-sm);
	}

	summary {
		min-height: 32px;
		cursor: pointer;
		color: var(--ink-soft);
	}

	.prototype p {
		margin: 8px 0 0;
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

	@media (max-width: 640px) {
		.layout {
			padding: 12px 12px 32px;
			gap: 16px;
		}
	}
</style>
