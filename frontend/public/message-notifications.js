// Coaching updates arrive without their text; workout reminders name the rider's own session and where to open it.
const COACHING = {title: 'SurgeIQ Lab', body: 'You have a new coaching update.', url: '/messages', tag: 'surgeiq-coaching-updates'};

function alertFrom(event) {
 let data = {};
 try {
  data = event.data ? event.data.json() : {};
 } catch {
  data = {};
 }
 const text = value => typeof value === 'string' && value ? value : null;
 // Only a path in this app, never another site.
 const url = text(data.url) && data.url.startsWith('/') && !data.url.startsWith('//') ? data.url : COACHING.url;
 return {title: text(data.title) || COACHING.title, body: text(data.body) || COACHING.body, url,
  tag: text(data.tag) || COACHING.tag};
}

self.addEventListener('push', event => {
 const alert = alertFrom(event);
 event.waitUntil(self.registration.showNotification(alert.title, {
  body: alert.body,
  icon: '/favicon-32x32.png',
  tag: alert.tag,
  data: {url: alert.url},
 }));
});

self.addEventListener('notificationclick', event => {
 event.notification.close();
 const path = event.notification.data?.url || COACHING.url;
 event.waitUntil((async () => {
  const url = new URL(path, self.location.origin);
  const windows = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
  // An open inbox is reused whatever thread it shows; a reminder's page only when it shows that day.
  const open = windows.find(client => {
   const current = new URL(client.url);
   return current.pathname === url.pathname && (path === COACHING.url || current.search === url.search);
  });
  if (open) return open.focus();
  return self.clients.openWindow(url.href);
 })());
});
