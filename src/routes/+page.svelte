<!--
	TEMPORARY PLACEHOLDER. A setup check, not a designed screen. Signing in goes
	straight to the entry form; this page is only here for signing out.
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

	<p><a href="/entry">Log facts</a></p>

	<form method="POST" action="/logout">
		<button type="submit">Sign out</button>
	</form>
</main>
