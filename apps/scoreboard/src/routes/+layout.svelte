<script lang="ts">
  import '@fontsource-variable/dm-sans/wght.css';
  import '@fontsource-variable/playfair-display/wght.css';
  import '@mgs/ui/tokens.css';
  import '../app.css';
  import { startSeason } from '$lib/season.svelte';

  let { children } = $props();

  // Start the live listeners from the layout. That puts the Firebase SDK in the app shell's
  // preloaded files, so a phone downloads it alongside the page code instead of after it.
  // (Every route uses the season data; startSeason() is idempotent.)
  startSeason();
</script>

{@render children()}
