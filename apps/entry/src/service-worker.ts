/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true" />
/// <reference lib="esnext" />
/// <reference lib="webworker" />

// Caches the app shell so the entry app opens with no signal on the field.
// Firebase/Firestore traffic is NEVER intercepted — the SDK owns offline data.

import { build, files, version } from '$service-worker';

const sw = self as unknown as ServiceWorkerGlobalScope;
const CACHE = `mgs-entry-${version}`;
// '/' is the app shell (adapter-static's index.html fallback). It is in neither `build` nor `files`,
// so it must be listed, or a reload with no signal has no page to open.
const SHELL = '/';
const ASSETS = [...build, ...files];

sw.addEventListener('install', (event) => {
  // Cache the new shell but DON'T skipWaiting automatically — the page decides when to switch
  // (silently when the prefect is idle, or on a tap mid-entry), so a reload never wipes a
  // half-entered race. The client sends SKIP_WAITING when it's safe to activate.
  // The shell is fetched past the HTTP cache: a stale index.html would point at the previous
  // release's asset files, which this cache doesn't hold.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([new Request(SHELL, { cache: 'reload' }), ...ASSETS])));
});

sw.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | undefined)?.type === 'SKIP_WAITING') void sw.skipWaiting();
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => sw.clients.claim()),
  );
});

sw.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== sw.location.origin) return; // let Firebase handle its own requests

  // Page loads (including /?code=… QR links): network first so a deploy shows up straight away,
  // and the cached shell when there's no signal.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(async () => (await caches.match(SHELL, { cacheName: CACHE })) ?? Response.error()),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cached = await caches.match(req);
      if (cached) return cached;
      try {
        return await fetch(req);
      } catch {
        const fallback = await caches.match(SHELL);
        return fallback ?? Response.error();
      }
    })(),
  );
});
