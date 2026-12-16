import {useEffect, useState} from 'react';
import {disableMessagePush, enableMessagePush, messagePushIsMine} from '../api/messaging';

function serverKey(key: string) {
 const base64 = key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - key.length % 4) % 4);
 return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
}

const supported = () => typeof window !== 'undefined' && window.isSecureContext &&
 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// This browser's alert subscription (coaching updates and workout reminders share it), and a switch for it.
export function useBrowserAlerts(pushKey: string) {
 const [subscription, setSubscription] = useState<PushSubscription | null>(null);
 const browserSupportsPush = supported();

 useEffect(() => {
  if (!browserSupportsPush) return;
  let active = true;
  // Shown as on only when the subscription is this account's: on a shared browser it may be another rider's.
  navigator.serviceWorker.getRegistration().then(worker => worker?.pushManager.getSubscription()).then(async result => {
   const mine = result ? await messagePushIsMine(result.endpoint) : false;
   if (active) setSubscription(mine ? result! : null);
  }).catch(() => {});
  return () => { active = false; };
 }, [browserSupportsPush]);

 // Turns alerts on or off in this browser; the message to show afterwards.
 async function toggle() {
  if (subscription) {
   await disableMessagePush(subscription.endpoint);
   await subscription.unsubscribe();
   setSubscription(null);
   return 'Browser notifications turned off here.';
  }
  if (await Notification.requestPermission() !== 'granted') throw new Error('Allow notifications in your browser to turn on alerts.');
  await navigator.serviceWorker.register('/message-notifications.js');
  const registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const next = existing ?? await registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: serverKey(pushKey)});
  try {
   await enableMessagePush(next);
  } catch (error) {
   if (!existing) await next.unsubscribe().catch(() => {});
   throw error;
  }
  setSubscription(next);
  return 'Browser notifications turned on here.';
 }

 return {browserSupportsPush, subscription, toggle};
}
