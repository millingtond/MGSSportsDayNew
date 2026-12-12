import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

// MGS_BUILD_DIR lets the end-to-end tests build an emulator-wired copy into build-e2e/, so it
// can never end up in build/, which is what `firebase deploy` ships.
const OUT = process.env.MGS_BUILD_DIR || 'build';

/** @type {import('@sveltejs/kit').Config} */
export default {
  preprocess: vitePreprocess(),
  kit: {
    adapter: adapter({ fallback: 'index.html', strict: false, pages: OUT, assets: OUT }),
  },
};
