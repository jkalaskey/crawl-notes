<!--
	The sticky header: the authoring screens, and whether every fact has
	reached the database. The book and chapter live above the fact form
	(ChapterBar.svelte).
-->
<script lang="ts">
	import { inPrototype, screenPath } from '#lib/cleanup/prototype.ts';
	import { getEntryStore } from './store.svelte';

	const store = getEntryStore();

	const screens = [
		{ href: '/entry', label: 'Log facts' },
		{ href: '/subjects/new', label: 'New subject' },
		{ href: '/search', label: 'Search' },
		// PROTOTYPE: "Manage" holds Books and Terms (ManageNav.svelte).
		inPrototype()
			? { href: '/books', label: 'Manage', also: ['/terms'] }
			: { href: '/books', label: 'Books' }
	];
	const isCurrent = (screen: { href: string; also?: string[] }) =>
		[screen.href, ...(screen.also ?? [])].includes(screenPath());

	// The header's height, shared as a CSS variable so a field reached with
	// Tab scrolls clear of it (see scroll-padding in entry.css).
	let headerHeight = $state(0);
	$effect(() => {
		document.documentElement.style.setProperty('--header-height', `${headerHeight}px`);
	});
</script>

<header class="header" bind:clientHeight={headerHeight}>
	<div class="inner">
		<div class="brand">
			<span class="logo" aria-hidden="true">CN</span>
			<span class="name">Crawl Notes</span>
		</div>

		<nav aria-label="Authoring screens">
			{#each screens as screen (screen.href)}
				<!-- "eager" loads every screen's code up front, so switching works without signal. -->
				<a
					href={screen.href}
					data-sveltekit-preload-code="eager"
					aria-current={isCurrent(screen) ? 'page' : undefined}
				>
					{screen.label}
				</a>
			{/each}
		</nav>

		<div class="status">
			<span class="sync" class:pending={store.unsyncedCount > 0} role="status">
				{#if store.unsyncedCount > 0}
					<span class="dot" aria-hidden="true"></span>
					{store.unsyncedCount} not synced{store.queue.waiting === 'offline' ? ' · retrying' : ''}
					{#if store.queue.waiting === 'signed-out'}
						· <a href="/login" data-sveltekit-reload>Sign in</a>
					{/if}
				{:else}
					All saved
				{/if}
			</span>
		</div>
	</div>
</header>

<style>
	.header {
		position: sticky;
		top: 0;
		z-index: 30;
		background: var(--night);
		color: #fff;
	}

	.inner {
		max-width: 1280px;
		margin: 0 auto;
		padding: 10px 32px;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px 16px;
	}

	.brand {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.logo {
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		border-radius: 8px;
		background: var(--accent);
		font-family: var(--font-display);
		font-weight: 600;
	}

	.name {
		font-family: var(--font-display);
		font-weight: 600;
		font-size: 1.125rem;
	}

	nav {
		display: flex;
		gap: 4px;
	}

	nav a {
		display: flex;
		align-items: center;
		min-height: var(--touch);
		padding: 0 12px;
		border-radius: var(--radius);
		color: var(--ink-faint);
		text-decoration: none;
	}

	nav a:hover {
		color: #fff;
	}

	nav a[aria-current='page'] {
		background: var(--night-raised);
		color: #fff;
		font-weight: 500;
	}

	.status {
		display: flex;
		align-items: center;
		gap: 12px;
		font-size: var(--text-sm);
	}

	.sync {
		display: flex;
		align-items: center;
		gap: 6px;
		color: var(--ink-faint);
	}

	.sync.pending {
		color: #fcd58b;
	}

	.sync a {
		display: inline-flex;
		align-items: center;
		min-height: var(--touch);
		color: inherit;
	}

	.dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: currentColor;
	}

	@media (max-width: 640px) {
		.inner {
			padding: 8px 12px;
		}

		.name {
			display: none;
		}

		/* The links get a row of their own, under the logo and status. */
		nav {
			order: 1;
			width: 100%;
			justify-content: space-between;
		}

		nav a {
			padding: 0 8px;
			white-space: nowrap;
		}
	}
</style>
