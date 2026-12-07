importScripts('https://www.gstatic.com/firebasejs/10.5.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.5.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyC7B1Ow2Ou6D92Lq-LwihttVUmsX9ZNPpA",
  authDomain: "newband-calendar.firebaseapp.com",
  projectId: "newband-calendar",
  storageBucket: "newband-calendar.firebasestorage.app",
  messagingSenderId: "813286930712",
  appId: "1:813286930712:web:f3bf56b925f59fb9d4866d"
});

firebase.messaging();

// Force the new service worker to activate immediately
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Open or focus the app when the notification is tapped
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('/');
      }
    })
  );
});