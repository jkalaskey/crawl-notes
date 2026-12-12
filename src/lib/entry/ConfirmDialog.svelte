<!--
	Asks before something a stray tap shouldn't do: switching the chapter or
	subject of a half-filled fact, discarding edits, or deleting a fact.
	Staying is the safe choice: it has focus when the dialog opens, and
	Escape stays too. The text between the tags is the question's details.

	To open it: give it `bind:this={confirm}`, then call `confirm.open()`.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';

	type Props = {
		title: string;
		switchLabel?: string; // left out: there's only one button, to close it
		stayLabel: string;
		onswitch?: () => void;
		onclose?: () => void; // runs after either choice
		children: Snippet;
	};

	let { title, switchLabel, stayLabel, onswitch, onclose, children }: Props = $props();

	const id = $props.id(); // unique, so two dialogs can share a page
	let dialog: HTMLDialogElement;
	let stayButton: HTMLButtonElement;

	export function open() {
		dialog.showModal();
		// So Enter or Space picks the safe choice.
		stayButton.focus();
	}

	function confirmSwitch() {
		onswitch?.();
		dialog.close();
	}
</script>

<dialog bind:this={dialog} aria-labelledby={`${id}-title`} class="confirm" {onclose}>
	<h2 id={`${id}-title`}>{title}</h2>
	<div class="details">{@render children()}</div>
	<div class="actions">
		{#if switchLabel}
			<button type="button" class="button" onclick={confirmSwitch}>{switchLabel}</button>
		{/if}
		<button
			type="button"
			class="button primary"
			bind:this={stayButton}
			onclick={() => dialog.close()}
		>
			{stayLabel}
		</button>
	</div>
</dialog>

<style>
	/* A sheet from the bottom on phones, centered on desktop. */
	.confirm {
		width: min(480px, 100vw - 32px);
		box-sizing: border-box;
		padding: 20px;
		border: none;
		border-radius: var(--radius-lg);
		color: var(--ink);
	}

	.confirm::backdrop {
		background: rgb(21 23 28 / 0.5);
	}

	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 1.125rem;
	}

	.details {
		margin: 8px 0 20px;
	}

	/* :global because the paragraphs come from the screen using the dialog. */
	.details :global(p) {
		margin: 0;
	}

	.details :global(p + p) {
		margin-top: 8px;
	}

	/* Stay (the safe choice) sits on the right, where the eye ends. */
	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 8px;
	}

	@media (max-width: 640px) {
		.confirm {
			width: 100vw;
			max-width: none;
			margin: auto 0 0;
			border-radius: var(--radius-lg) var(--radius-lg) 0 0;
			padding-bottom: calc(20px + env(safe-area-inset-bottom));
		}

		/* Full-width buttons in thumb reach, Stay on top. */
		.actions {
			flex-direction: column-reverse;
		}

		.actions .button {
			min-height: 52px;
		}
	}
</style>
