import {useEffect, useState} from 'react';
import {disableMessagePush, enableMessagePush, setMessageEmail} from '../api/messaging';

function serverKey(key: string) {
 const base64 = key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - key.length % 4) % 4);
 return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
}

const supported = () => typeof window !== 'undefined' && window.isSecureContext &&
 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export default function MessageNotificationSettings({email, pushKey, onEmailChange}: {
 email: boolean; pushKey: string; onEmailChange: (enabled: boolean) => void;
}) {
 const [subscription, setSubscription] = useState<PushSubscription | null>(null);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [status, setStatus] = useState('');
 const browserSupportsPush = supported();

 useEffect(() => {
  if (!browserSupportsPush) return;
  let active = true;
  navigator.serviceWorker.getRegistration().then(worker => worker?.pushManager.getSubscription()).then(result => {
   if (active) setSubscription(result ?? null);
  }).catch(() => {});
  return () => { active = false; };
 }, [browserSupportsPush]);

 async function change(action: () => Promise<void>) {
  setBusy(true);
  setError('');
  setStatus('');
  try {
   await action();
  } catch (error) {
   setError(error instanceof Error ? error.message : 'Couldn’t update notifications.');
  } finally {
   setBusy(false);
  }
 }

 async function togglePush() {
  if (subscription) {
   await disableMessagePush(subscription.endpoint);
   await subscription.unsubscribe();
   setSubscription(null);
   setStatus('Browser notifications turned off here.');
   return;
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
  setStatus('Browser notifications turned on here.');
 }

 return <details className="message-notifications">
  <summary>Notifications</summary>
  <div className="message-notification-options">
   <label className="message-email-option">
    <input type="checkbox" disabled={busy} checked={email} onChange={event => {
     const enabled = event.target.checked;
     void change(async () => {
      const saved = await setMessageEmail(enabled);
      onEmailChange(saved.message_daily_email);
      setStatus('Email preference saved.');
     });
    }}/>
    Daily email for updates from my coaches
   </label>
   {browserSupportsPush && (pushKey || subscription) ?
    <button type="button" className="outline" disabled={busy} onClick={() => void change(togglePush)}>
     {subscription ? 'Turn off browser notifications' : 'Turn on browser notifications'}
    </button> :
    <p>{pushKey ? 'Browser notifications are unavailable in this browser.' : 'Browser notifications are unavailable on this server.'}</p>}
   {error && <p role="alert">{error}</p>}
   {status && <p role="status">{status}</p>}
  </div>
 </details>;
}
