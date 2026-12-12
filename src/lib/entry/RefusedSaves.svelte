<!--
	Shown only when the database refused a save (not when there's no signal:
	those retry by themselves). Lists each one with the reason. They stay on
	this device until "Try again" works or Justin discards them.
-->
<script lang="ts">
	import ConfirmDialog from './ConfirmDialog.svelte';
	import type { Job } from './queue.svelte';
	import { getEntryStore } from './store.svelte';

	const store = getEntryStore();

	const refused = $derived(store.refusedJobs);

	let confirm: ConfirmDialog;
	let discarding = $state.raw<Job | null>(null);

	function askDiscard(job: Job) {
		discarding = job;
		confirm.open();
	}
</script>

{#if refused.length}
	<section class="refused" aria-labelledby="refused-title">
		<div class="head">
			<h2 id="refused-title">
				{refused.length === 1 ? '1 thing' : `${refused.length} things`} couldn’t be saved
			</h2>
			<button type="button" class="button" onclick={() => store.queue.retryRefused()}>
				Try again
			</button>
		</div>
		<ul>
			{#each refused as job (job.key)}
				<li>
					<div>
						<p>{store.describe(job)}</p>
						<p class="error">{job.problem}</p>
					</div>
					<button type="button" class="button quiet" onclick={() => askDiscard(job)}>
						Discard
					</button>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<ConfirmDialog
	bind:this={confirm}
	title="Discard this?"
	switchLabel="Discard"
	stayLabel="Keep it"
	onswitch={() => discarding && store.discard(discarding)}
	onclose={() => (discarding = null)}
>
	{#if discarding}<p>{store.describe(discarding)}</p>{/if}
	<p>It was never saved, so this can’t be undone.</p>
</ConfirmDialog>

<style>
	.refused {
		max-width: 1216px;
		margin: 24px auto 0;
		padding: 16px;
		box-sizing: border-box;
		border: 1px solid var(--danger);
		border-radius: var(--radius-lg);
		background: var(--paper);
	}

	.head,
	li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 1.125rem;
	}

	ul {
		list-style: none;
		margin: 8px 0 0;
		padding: 0;
	}

	li {
		padding: 8px 0;
		border-top: 1px solid var(--line);
	}

	li div {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	p {
		margin: 0;
	}

	@media (max-width: 1280px) {
		.refused {
			margin: 16px 12px 0;
		}
	}
</style>
