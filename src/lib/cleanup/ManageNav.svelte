<!--
	Links between the screens under "Manage" in the header.
-->
<script lang="ts">
	import { screenPath } from './prototype';

	const screens = [
		{ href: '/books', label: 'Books' },
		{ href: '/terms', label: 'Terms' }
	];
</script>

<nav aria-label="Manage">
	{#each screens as screen (screen.href)}
		<a href={screen.href} aria-current={screenPath() === screen.href ? 'page' : undefined}>
			{screen.label}
		</a>
	{/each}
</nav>

<style>
	nav {
		display: flex;
		gap: 20px;
		border-bottom: 1px solid var(--line-strong);
	}

	a {
		display: flex;
		align-items: center;
		min-width: var(--touch);
		min-height: var(--touch);
		margin-bottom: -1px; /* so the marker covers the line */
		border-bottom: 2px solid transparent;
		color: var(--ink-soft);
		text-decoration: none;
	}

	a[aria-current='page'] {
		border-color: var(--accent);
		color: var(--ink);
		font-weight: 500;
	}
</style>
