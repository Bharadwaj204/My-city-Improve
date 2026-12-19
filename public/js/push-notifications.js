// Push notification handling for My City app

class PushNotificationManager {
  constructor() {
    this.isSupported = 'serviceWorker' in navigator && 'PushManager' in window;
    this.swRegistration = null;
  }

  async init() {
    if (!this.isSupported) {
      console.log('Push notifications not supported');
      return false;
    }

    try {
      // Register service worker
      this.swRegistration = await navigator.serviceWorker.register('/sw.js');
      console.log('Service Worker registered', this.swRegistration);

      // Request notification permission
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        console.log('Notification permission denied');
        return false;
      }

      // Subscribe to push notifications
      await this.subscribeToPush();
      return true;
    } catch (err) {
      console.error('Push notification init error:', err);
      return false;
    }
  }

  async subscribeToPush() {
    try {
      // Get public key from server (in a real app, you'd fetch this from an endpoint)
      const publicKey = 'BMJ_7MNB8_YM4lMDWK-LHn7Oe-sNtzdZBkzgNf3SevN8eP9MgE8kPXUQ8b-MaQI_vCMk5bfKStq1vID_tpuocug';
      
      const subscription = await this.swRegistration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: this.urlBase64ToUint8Array(publicKey)
      });

      // Send subscription to server
      const response = await fetch('/api/push/subscribe', {
        method: 'POST',
        body: JSON.stringify(subscription),
        headers: {
          'Content-Type': 'application/json'
        }
      });

      if (!response.ok) {
        throw new Error('Failed to subscribe to push notifications');
      }

      console.log('Subscribed to push notifications');
      return true;
    } catch (err) {
      console.error('Push subscription error:', err);
      return false;
    }
  }

  urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding)
      .replace(/\-/g, '+')
      .replace(/_/g, '/');

    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);

    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }
}

// Service worker event listeners
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', event => {
    console.log('Message from service worker:', event.data);
  });
}

// Initialize push notifications when DOM is loaded
document.addEventListener('DOMContentLoaded', async () => {
  // Only initialize push notifications on pages where users would want them
  if (window.location.pathname === '/' || window.location.pathname === '/index.html') {
    const pushManager = new PushNotificationManager();
    await pushManager.init();
  }
});