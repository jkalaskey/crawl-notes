<!--
	TEMPORARY PLACEHOLDER. A setup check, not a designed screen. It goes away
	when the approved entry form is built.
-->
<script lang="ts">
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>Crawl Notes</title>
</svelte:head>

<main>
	<h1>Crawl Notes</h1>

	<p>Signed in as {data.email}.</p>

	{#if data.dbError}
		<p>Database error: {data.dbError}</p>
	{:else if data.isAdmin}
		<p>Admin access: yes. Setup is working.</p>
	{:else}
		<p>Admin access: no. Add this account to the admins table (see README).</p>
	{/if}

	<p><a href="/entry">Fact entry (prototype)</a></p>

	<form method="POST" action="/logout">
		<button type="submit">Sign out</button>
	</form>
</main>
