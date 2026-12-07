// The store screen's service worker, served by Endcapt at /screen-sw.js for the scope /screen. It keeps the page
// itself, network first, so a screen restarted with no network still opens /screen; its list and files are kept
// by the page (probe/screen.ts). Built as a classic worker: nothing is imported at run time.
import { handles } from './sw-route';

// The little of the worker scope this uses (the project's types are the DOM's, not the webworker lib's).
type Waits = Event & { waitUntil(p: Promise<unknown>): void };
type Fetch = Waits & { request: Request; respondWith(r: Promise<Response>): void };
declare const self: {
  location: Location; clients: { claim(): Promise<void> }; skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate' | 'fetch', f: (e: Fetch) => void): void;
};
const CACHE = 'endcapt-screen-page';

self.addEventListener('install', () => { void self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || !handles(new URL(req.url), self.location.origin)) return;
  e.respondWith((async () => {
    try {
      const r = await fetch(req);
      if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(req, copy))); } // never an error page
      return r;
    } catch {
      return (await caches.match(req)) ?? Response.error();
    }
  })());
});
