// Service worker for My City push notifications

self.addEventListener('install', event => {
  console.log('Service Worker installed');
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  console.log('Service Worker activated');
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', event => {
  console.log('Push event received:', event);
  
  let data;
  if (event.data) {
    data = event.data.json();
  } else {
    data = {
      title: 'My City Update',
      body: 'A new update is available',
      icon: '/favicon.ico'
    };
  }
  
  const options = {
    body: data.body,
    icon: data.icon || '/favicon.ico',
    badge: '/favicon.ico',
    data: data.data || {},
    actions: [
      {
        action: 'view',
        title: 'View Details'
      },
      {
        action: 'close',
        title: 'Close'
      }
    ]
  };
  
  event.waitUntil(
    self.registration.showNotification(data.title, options)
  );
});

self.addEventListener('notificationclick', event => {
  console.log('Notification click received:', event);
  
  event.notification.close();
  
  const data = event.notification.data;
  
  if (event.action === 'view' || !event.action) {
    // Open the complaint page or the app
    event.waitUntil(
      self.clients.openWindow(data.url || '/')
    );
  }
});