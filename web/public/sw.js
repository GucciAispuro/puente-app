// Puente's service worker. It only does notifications: it shows the ones the
// server pushes while the app is closed and opens the right agent on tap.
// It never caches anything, so the app itself always loads from the server.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data.json();
  } catch {
    // an empty or unreadable push still has to show something
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Puente', {
      body: data.body || '',
      tag: data.tag || 'puente',
      renotify: true,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: data.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/';
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((w) => 'focus' in w);
      if (open) {
        open.postMessage({ t: 'open', url });
        return open.focus();
      }
      return self.clients.openWindow(url);
    })(),
  );
});
