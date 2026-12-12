<script lang="ts">
  // The Manchester Grammar School crest — the school's own artwork from mgs.org,
  // used as supplied (never redrawn, recoloured or stretched).
  //   variant="white"  — white shield, for Navy/Midnight grounds (the default)
  //   variant="colour" — full colour, for Paper/white grounds. Never on navy.
  // Size it by giving the parent a height; the width follows the shield's shape.
  // Pass decorative when the words "MGS"/"Manchester Grammar School" sit next to it.
  import { base } from '$app/paths';

  let {
    variant = 'white',
    title = 'Manchester Grammar School crest',
    decorative = false,
  }: { variant?: 'white' | 'colour'; title?: string; decorative?: boolean } = $props();
</script>

<img
  class="crest-img"
  src="{base}/{variant === 'colour' ? 'crest.svg' : 'crest-white.svg'}"
  alt={decorative ? '' : title}
  aria-hidden={decorative ? 'true' : undefined}
  draggable="false"
/>
