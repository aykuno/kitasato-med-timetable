const base = new URL(self.registration.scope);
const url = file => new URL(file, base).href;
const cachePrefix = 'timetable:' + base.href + ':offline-';
const cacheName = cachePrefix + 'v14';
const shell = [
  './', 'index.html', 'gate.css', 'unlock.js', 'manifest.webmanifest',
  'app/app.js', 'app/model.js', 'app/styles.css', 'app/mobile.js', 'app/campus.js',
  'icons/calendar-180.png', 'icons/calendar-192.png', 'icons/calendar-512.png',
];
const shellURLs = new Set(shell.map(url));
const manifestURL = url('protected/manifest.json');
const partPattern = /^[0-9a-f]{16}-[0-9]+\.bin$/;

async function checkedFetch(address, signal) {
  const response = await fetch(address, { cache: 'reload', signal });
  if (!response.ok || response.redirected) throw new Error('Unable to download the app');
  return response;
}

async function readManifest(response) {
  const data = await response.json();
  if (data.version !== 1 || !Array.isArray(data.parts) || data.parts.length === 0 ||
      data.parts.length > 128 || !data.parts.every(part => partPattern.test(part))) {
    throw new Error('Invalid timetable manifest');
  }
  return data;
}

async function updateTimetable(cache, signal) {
  const response = await checkedFetch(manifestURL, signal);
  const { parts } = await readManifest(response.clone());
  // The current manifest is switched only once every referenced encrypted part is available.
  await Promise.all(parts.map(async name => {
    const address = url('protected/' + name);
    if (!await cache.match(address)) await cache.put(address, await checkedFetch(address, signal));
  }));
  await cache.put(manifestURL, response.clone());
  return response;
}

async function downloadOffline() {
  const cache = await caches.open(cacheName);
  await cache.addAll(shell.map(file => new Request(url(file), { cache: 'reload' })));
  await updateTimetable(cache);
}

async function hasOfflineCopy() {
  const cache = await caches.open(cacheName);
  const response = await cache.match(manifestURL);
  if (!response) return false;
  const { parts } = await readManifest(response);
  const keys = await Promise.all([
    ...shell.map(file => cache.match(url(file))),
    ...parts.map(name => cache.match(url('protected/' + name))),
  ]);
  return keys.every(Boolean);
}

self.addEventListener('install', event => {
  event.waitUntil(downloadOffline().then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    const oldCaches = (await caches.keys()).filter(name => name.startsWith(cachePrefix) && name !== cacheName);
    await Promise.all(oldCaches.map(name => caches.delete(name)));
  })());
});

async function readableResource(address, request, refresh) {
  const cache = await caches.open(cacheName);
  const fallback = await cache.match(address);
  const timeout = new AbortController();
  const timer = fallback ? setTimeout(() => timeout.abort(), 3000) : undefined;
  try {
    if (refresh) return await updateTimetable(cache, timeout.signal);
    const response = await fetch(request, { cache: 'no-store', signal: timeout.signal });
    if (response.ok && !response.redirected) {
      await cache.put(address, response.clone());
      return response;
    }
    return fallback ?? response;
  } catch (error) {
    if (fallback) return fallback;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const requested = new URL(event.request.url);
  if (requested.origin !== base.origin || !requested.pathname.startsWith(base.pathname)) return;
  requested.search = '';
  requested.hash = '';
  const address = requested.href;
  if (address === manifestURL || shellURLs.has(address)) {
    event.respondWith(readableResource(address, event.request, address === manifestURL));
    return;
  }
  const part = requested.pathname.slice((base.pathname + 'protected/').length);
  if (requested.pathname.startsWith(base.pathname + 'protected/') && partPattern.test(part)) {
    event.respondWith((async () => {
      const cache = await caches.open(cacheName);
      return await cache.match(address) ?? fetch(event.request);
    })());
  }
});

self.addEventListener('message', event => {
  const port = event.ports[0];
  if (!port || !['offline-status', 'offline-download'].includes(event.data)) return;
  event.waitUntil((async () => {
    try {
      if (event.data === 'offline-download') await downloadOffline();
      port.postMessage({ ready: await hasOfflineCopy() });
    } catch {
      port.postMessage({ ready: await hasOfflineCopy().catch(() => false), error: true });
    }
  })());
});
