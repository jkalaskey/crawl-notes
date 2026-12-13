<!--
	The frame the edit and merge dialogs share: a title, the fields, and Cancel
	and Save at the bottom. Fills the screen on phones. Closing it with unsaved changes
	asks first. Ctrl+Enter (Cmd+Enter on a Mac) saves.

	To open it: give it `bind:this={dialog}`, then call `dialog.open()`.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import ConfirmDialog from '#lib/entry/ConfirmDialog.svelte';

	type Props = {
		title: string;
		changed: () => boolean; // whether anything has been edited
		onsave: () => boolean; // false keeps the dialog open, to fix a problem
		onclose?: () => void;
		saveLabel?: string;
		canSave?: boolean; // false disables the Save button
		danger?: Snippet; // a Delete button, on the left
		children: Snippet;
	};

	let {
		title,
		changed,
		onsave,
		onclose,
		saveLabel = 'Save',
		canSave = true,
		danger,
		children
	}: Props = $props();

	const id = $props.id(); // unique, so two dialogs can share a page
	let dialog: HTMLDialogElement;
	let confirm: ConfirmDialog;

	export function open() {
		dialog.showModal();
	}

	/** Closes without asking. */
	export function close() {
		dialog.close();
	}

	function tryClose() {
		if (changed()) confirm.open();
		else dialog.close();
	}

	function save(event?: SubmitEvent) {
		event?.preventDefault();
		if (canSave && onsave()) dialog.close();
	}
</script>

<!-- "cancel" is the browser's event for Escape (and Back on Android). -->
<dialog
	bind:this={dialog}
	class="edit"
	aria-labelledby={`${id}-title`}
	{onclose}
	oncancel={(e) => {
		if (e.target !== dialog) return;
		e.preventDefault();
		tryClose();
	}}
>
	<!-- The keydown listener catches Ctrl+Enter from any field inside the form. -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<form
		onsubmit={save}
		novalidate
		aria-labelledby={`${id}-title`}
		onkeydown={(e) => {
			if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
				e.preventDefault();
				save();
			}
		}}
	>
		<h2 id={`${id}-title`}>{title}</h2>
		<div class="fields">{@render children()}</div>
		<div class="actions">
			{#if danger}<div class="danger">{@render danger()}</div>{/if}
			<button type="button" class="button" onclick={tryClose}>Cancel</button>
			<button type="submit" class="button primary" disabled={!canSave}>{saveLabel}</button>
		</div>
	</form>
</dialog>

<ConfirmDialog
	bind:this={confirm}
	title="Discard your changes?"
	switchLabel="Discard changes"
	stayLabel="Keep editing"
	onswitch={() => dialog.close()}
>
	<p>You’ve made changes that aren’t saved.</p>
</ConfirmDialog>

<style>
	.edit {
		width: min(680px, 100vw - 32px);
		max-height: calc(100dvh - 48px);
		box-sizing: border-box;
		padding: 0;
		border: none;
		border-radius: var(--radius-lg);
		color: var(--ink);
	}

	.edit::backdrop {
		background: rgb(21 23 28 / 0.5);
	}

	/* The title and buttons stay put; the fields scroll between them. */
	.edit[open],
	form {
		display: flex;
		flex-direction: column;
		min-height: 0;
	}

	form {
		flex: 1;
	}

	h2 {
		margin: 0;
		padding: 18px 24px 12px;
		font-family: var(--font-display);
		font-size: 1.125rem;
	}

	.fields {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 20px;
		padding: 8px 24px 24px;
		overflow-y: auto;
	}

	.actions {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 8px;
		padding: 12px 24px;
		border-top: 1px solid var(--line);
	}

	.danger {
		margin-right: auto;
	}

	@media (max-width: 640px) {
		.edit {
			width: 100vw;
			max-width: none;
			height: 100dvh;
			max-height: none;
			margin: 0;
			border-radius: 0;
		}

		h2 {
			padding: 16px 16px 8px;
		}

		.fields {
			padding: 8px 16px 24px;
		}

		.actions {
			padding: 10px 16px calc(10px + env(safe-area-inset-bottom));
		}
	}
</style>
