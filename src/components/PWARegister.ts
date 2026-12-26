'use client';

import { useEffect } from 'react';

export default function PWARegister() {
  useEffect(() => {
    const isDevelopment = process.env.NODE_ENV !== 'production';

    if (isDevelopment) {
      return;
    }

    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      const registerWorker = () => {
        navigator.serviceWorker
          // The service worker next-pwa builds (it caches the app so it opens with no signal).
          // Registering register-sw.js here replaced it with a worker that cached nothing.
          .register('/sw.js')
          .then(registration => {
            console.log('SW registered: ', registration);
          })
          .catch(registrationError => {
            console.log('SW registration failed: ', registrationError);
          });
      };
      // This usually runs after the page has loaded, when a 'load' listener would never fire
      if (document.readyState === 'complete') registerWorker();
      else window.addEventListener('load', registerWorker, { once: true });
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        console.log('Service Worker updated');
      });
    }

    // No reload when the signal comes back: it would interrupt someone mid-task (attendance marked
    // offline is kept on the phone and sent automatically)
    window.addEventListener('online', () => {
      console.log('App is online');
    });

    window.addEventListener('offline', () => {
      console.log('App is offline');
    });
  }, []);

  return null;
}
