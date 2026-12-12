<!-- A text with the searched words marked. -->
<script lang="ts">
	import { highlight } from './search';

	let { text, words }: { text: string; words: string[] } = $props();
</script>

{#each highlight(text, words) as piece, i (i)}{#if piece.hit}<mark>
			{piece.text}
		</mark>{:else}{piece.text}{/if}{/each}

<style>
	mark {
		border-radius: 3px;
		background: #fde9a8;
		color: inherit;
	}
</style>
