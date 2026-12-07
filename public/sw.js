/*
 * STANDARD.Rent — Service Worker KILL SWITCH
 * ------------------------------------------
 * The legacy app shipped a precaching service worker (Serwist) that kept
 * serving the stale pre-rebuild app shell even after the server had moved
 * on, trapping users on the old "verifying identity" screen.
 *
 * This replacement script is fetched by any browser that still holds the
 * old registration (the browser byte-checks /sw.js on navigation). On
 * activation it purges every cache, unregisters itself, and reloads all
 * open clients so the user lands on the live app.
 */
self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    (async function () {
      // 1. Purge every cache owned by this origin.
      try {
        var keys = await self.caches.keys();
        await Promise.all(
          keys.map(function (k) {
            return self.caches.delete(k);
          })
        );
      } catch (e) {
        /* caches API unavailable — nothing to purge */
      }

      // 2. Take control of any currently open pages.
      try {
        await self.clients.claim();
      } catch (e) {
        /* no clients to claim */
      }

      // 3. Reload every open window so it drops the stale app shell.
      try {
        var windows = await self.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        });
        windows.forEach(function (client) {
          try {
            if (client.navigate && client.url) client.navigate(client.url);
          } catch (e) {
            /* cross-origin client — skip */
          }
        });
      } catch (e) {
        /* no windows to reload */
      }

      // 4. Remove this kill switch itself — the app is now served fresh.
      try {
        await self.registration.unregister();
      } catch (e) {
        /* already unregistered */
      }
    })()
  );
});

// No fetch handler: with the switch unregistered, network traffic flows
// straight to the server with no interception.
