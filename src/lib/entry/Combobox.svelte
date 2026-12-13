<!--
	A text field with a suggestion list (a "combobox"). Used by the Subject,
	About and Tags fields.

	- Type to filter. Up/Down moves through suggestions, Enter picks, Escape closes.
	- On phones the open field becomes a full-screen sheet, so the list isn't
	  hidden behind the keyboard. That's done in CSS (see .open below).
	- The parent decides what the suggestions are. When one is picked, the
	  parent's `onpick` runs; if it returns true, the list stays open (used
	  for "pick a type for the new entity").
-->
<script module lang="ts">
	export type Option = {
		id: string;
		label: string;
		hint?: string; // shown on the right, like the entity type
		tone?: 'create' | 'suggest'; // "+ Create…" or "Did you mean…?" styling
	};
</script>

<script lang="ts">
	import { tick, type Snippet } from 'svelte';

	type Props = {
		id: string;
		label: string;
		optional?: boolean;
		query?: string;
		options: Option[];
		onpick: (option: Option) => boolean | void;
		placeholder?: string;
		heading?: string; // shown above the list, like "Pick a type for…"
		note?: string; // shown with the list, like "3 more. Type to search."
		invalid?: boolean;
		describedby?: string;
		chips?: Snippet; // already-picked values, shown before the text field
		showInput?: boolean;
		inputEl?: HTMLInputElement;
	};

	let {
		id,
		label,
		optional = false,
		query = $bindable(''),
		options,
		onpick,
		placeholder = '',
		heading,
		note,
		invalid = false,
		describedby,
		chips,
		showInput = true,
		inputEl = $bindable()
	}: Props = $props();

	let open = $state(false);
	let active = $state(0);
	let root: HTMLDivElement;
	let listEl = $state<HTMLUListElement>();
	let popup = $state<HTMLDivElement>();

	const listId = $derived(`${id}-list`);
	// Keep the highlighted option inside the list when the list changes.
	const activeIndex = $derived(Math.min(active, options.length - 1));
	const showList = $derived(open && (options.length > 0 || !!heading));

	// A dialog cuts off what hangs below its edge, so there the list scrolls
	// into view when it opens.
	$effect(() => {
		if (popup?.closest('dialog')) popup.scrollIntoView({ block: 'nearest' });
	});

	function pick(option: Option) {
		const keepOpen = onpick(option);
		active = 0;
		if (!keepOpen) open = false;
		inputEl?.focus();
	}

	// Scrolls the list so the option the arrow keys landed on is in view.
	// `tick` waits for the page to show the new highlight first.
	async function showActive() {
		await tick();
		listEl?.children[activeIndex]?.scrollIntoView({ block: 'nearest' });
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			open = true;
			active = Math.min(activeIndex + 1, options.length - 1);
			showActive();
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			active = Math.max(activeIndex - 1, 0);
			showActive();
		} else if (event.key === 'Enter' && showList && options[activeIndex]) {
			// Ctrl/Cmd+Enter is "save the fact", so leave it alone.
			if (event.ctrlKey || event.metaKey) return;
			event.preventDefault();
			pick(options[activeIndex]);
		} else if (event.key === 'Escape' && open) {
			event.preventDefault();
			open = false;
		}
	}

	// Close when focus leaves the whole component.
	function onfocusout(event: FocusEvent) {
		if (!root.contains(event.relatedTarget as Node | null)) open = false;
	}
</script>

<div class="combobox" class:open bind:this={root} {onfocusout}>
	<div class="top">
		<label class="label" for={id}>
			{label}
			{#if optional}<span class="optional">(optional)</span>{/if}
		</label>
		<button type="button" class="button quiet done" onclick={() => (open = false)}>Done</button>
	</div>

	<div class="box" class:invalid>
		{@render chips?.()}
		{#if showInput}
			<input
				{id}
				bind:this={inputEl}
				bind:value={query}
				type="text"
				role="combobox"
				autocomplete="off"
				aria-expanded={showList}
				aria-controls={listId}
				aria-activedescendant={showList && options[activeIndex]
					? `${listId}-${activeIndex}`
					: undefined}
				aria-invalid={invalid}
				aria-describedby={describedby}
				{placeholder}
				onfocus={() => (open = true)}
				oninput={() => {
					open = true;
					active = 0;
				}}
				{onkeydown}
			/>
		{/if}
	</div>

	{#if showList}
		<div class="popup" bind:this={popup}>
			{#if heading}<p class="heading">{heading}</p>{/if}
			<ul bind:this={listEl} id={listId} role="listbox" aria-label={heading ?? label}>
				{#each options as option, i (option.id)}
					<!-- Options are picked with the mouse or the keys above; focus stays in the text field. -->
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<li
						id={`${listId}-${i}`}
						role="option"
						aria-selected={i === activeIndex}
						class={option.tone}
						onmousedown={(e) => e.preventDefault()}
						onclick={() => pick(option)}
						onmousemove={() => (active = i)}
					>
						<span>{option.label}</span>
						{#if option.hint}<span class="option-hint">{option.hint}</span>{/if}
					</li>
				{/each}
			</ul>
			{#if note}
				<!-- Clicking the note keeps focus in the text field, so the list stays open. -->
				<p class="note" role="presentation" onmousedown={(e) => e.preventDefault()}>{note}</p>
			{/if}
		</div>
	{/if}
</div>

<style>
	.combobox {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}

	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	/* "Done" only appears in the phone sheet. */
	.done {
		display: none;
	}

	.box {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		min-height: var(--touch);
		box-sizing: border-box;
		padding: 4px 8px;
		border: 1px solid var(--line-strong);
		border-radius: var(--radius);
		background: var(--paper);
	}

	/* The text field inside has no outline of its own, so the whole box shows
	   the same focus ring as every other field. */
	.box:has(input:focus) {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}

	.box.invalid {
		border-color: var(--danger);
	}

	.box input {
		flex: 1;
		min-width: 8ch;
		min-height: 34px;
		border: none;
		outline: none;
		background: transparent;
	}

	/* The list scrolls inside the popup; the heading and note stay in view. */
	.popup {
		display: flex;
		flex-direction: column;
		position: absolute;
		top: 100%;
		left: 0;
		right: 0;
		z-index: 20;
		margin-top: 4px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--paper);
		box-shadow: 0 8px 24px rgb(21 23 28 / 0.12);
		max-height: 320px;
	}

	.heading {
		margin: 0;
		padding: 10px 12px 4px;
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}

	.note {
		margin: 0;
		padding: 10px 12px;
		border-top: 1px solid var(--line);
		font-size: var(--text-sm);
		color: var(--ink-soft);
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 4px 0;
		min-height: 0; /* lets the list shrink and scroll */
		overflow-y: auto;
	}

	li {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		min-height: var(--touch);
		box-sizing: border-box;
		padding: 8px 12px;
		cursor: pointer;
	}

	li[aria-selected='true'] {
		background: var(--canvas);
	}

	li.create {
		color: var(--accent-ink);
		font-weight: 500;
	}

	li.suggest {
		background: var(--accent-wash);
		color: var(--accent-ink);
	}

	li.suggest[aria-selected='true'] {
		background: #ffe2d3;
	}

	.option-hint {
		font-size: var(--text-sm);
		color: var(--ink-soft);
		white-space: nowrap;
	}

	/* Phones: an open field fills the screen, with the list below it. */
	@media (max-width: 640px) {
		.combobox.open {
			position: fixed;
			inset: 0;
			z-index: 50;
			padding: 12px 16px;
			background: var(--paper);
			overflow-y: auto;
		}

		.combobox.open .done {
			display: inline-flex;
			align-items: center;
		}

		.combobox.open .popup {
			position: static;
			border: none;
			box-shadow: none;
			max-height: none;
		}

		/* Above the list here: below it, the phone's keyboard could cover it. */
		.note {
			order: -1;
			border-top: none;
			padding-bottom: 4px;
		}
	}
</style>
