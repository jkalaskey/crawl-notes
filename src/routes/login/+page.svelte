<!--
	TEMPORARY PLACEHOLDER. Unstyled on purpose: the real sign-in screen waits
	for design approval (CLAUDE.md, hard rule 7).
-->
<script lang="ts">
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
</script>

<svelte:head>
	<title>Sign in · Crawl Notes</title>
</svelte:head>

<main>
	<h1>Crawl Notes</h1>

	<form method="POST">
		{#if form?.message}
			<p role="alert">{form.message}</p>
		{/if}

		<p>
			<label for="email">Email</label><br />
			<input
				id="email"
				name="email"
				type="email"
				autocomplete="username"
				required
				value={form?.email ?? ''}
			/>
		</p>

		<p>
			<label for="password">Password</label><br />
			<input
				id="password"
				name="password"
				type="password"
				autocomplete="current-password"
				required
			/>
		</p>

		<button type="submit">Sign in</button>
	</form>
</main>
