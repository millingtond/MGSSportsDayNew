<script lang="ts" module>
  export type IconName =
    | 'dashboard' | 'trophy' | 'inbox' | 'calendar' | 'map' | 'flag'
    | 'award' | 'sliders' | 'key' | 'user-check' | 'users' | 'file' | 'mic' | 'activity' | 'check';
</script>

<script lang="ts">
  // Simple 24px line icons for the console nav (replacing emoji, which render differently on
  // every platform and can't take the brand colour). Stroke uses currentColor.
  let { name }: { name: IconName } = $props();
</script>

<svg class="nav-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
  {#if name === 'dashboard'}
    <rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" />
  {:else if name === 'trophy'}
    <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" />
  {:else if name === 'inbox'}
    <path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
  {:else if name === 'calendar'}
    <rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" />
  {:else if name === 'map'}
    <path d="M9 3 3 6v15l6-3 6 3 6-3V3l-6 3-6-3z" /><path d="M9 3v15M15 6v15" />
  {:else if name === 'flag'}
    <path d="M4 22V4M4 4h13l-2.5 4L17 12H4" />
  {:else if name === 'award'}
    <circle cx="12" cy="8" r="6" /><path d="M8.2 13.2 7 22l5-3 5 3-1.2-8.8" />
  {:else if name === 'sliders'}
    <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />
  {:else if name === 'key'}
    <circle cx="7.5" cy="15.5" r="4.5" /><path d="m10.7 12.3 9.8-9.8M17 6l3 3M15 8l2 2" />
  {:else if name === 'user-check'}
    <circle cx="9" cy="7" r="4" /><path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2" /><path d="m16 11 2 2 4-4" />
  {:else if name === 'mic'}
    <rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4M8 22h8" />
  {:else if name === 'check'}
    <circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.8 2.8L16.5 9.5" />
  {:else if name === 'activity'}
    <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
  {:else if name === 'users'}
    <circle cx="9" cy="7" r="4" /><path d="M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M16 3.13a4 4 0 0 1 0 7.75M22 21v-2a4 4 0 0 0-3-3.87" />
  {:else}
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8" />
  {/if}
</svg>

<style>
  .nav-icon { flex: none; display: block; }
</style>
