self.addEventListener('push', event => {
 event.waitUntil(self.registration.showNotification('SurgeIQ Lab', {
  body: 'You have a new coaching update.',
  icon: '/favicon-32x32.png',
  tag: 'surgeiq-coaching-updates',
 }));
});

self.addEventListener('notificationclick', event => {
 event.notification.close();
 event.waitUntil((async () => {
  const url = new URL('/messages', self.location.origin).href;
  const windows = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
  const inbox = windows.find(client => new URL(client.url).pathname === '/messages');
  if (inbox) return inbox.focus();
  return self.clients.openWindow(url);
 })());
});
