import {useState} from 'react';
import {setMessageEmail} from '../api/messaging';
import {useBrowserAlerts} from '../hooks/useBrowserAlerts';

export default function MessageNotificationSettings({email, pushKey, onEmailChange}: {
 email: boolean; pushKey: string; onEmailChange: (enabled: boolean) => void;
}) {
 const {browserSupportsPush, subscription, toggle} = useBrowserAlerts(pushKey);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [status, setStatus] = useState('');

 async function change(action: () => Promise<string>) {
  setBusy(true);
  setError('');
  setStatus('');
  try {
   setStatus(await action());
  } catch (error) {
   setError(error instanceof Error ? error.message : 'Couldn’t update notifications.');
  } finally {
   setBusy(false);
  }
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
      return 'Email preference saved.';
     });
    }}/>
    Daily email for updates from my coaches
   </label>
   {browserSupportsPush && (pushKey || subscription) ?
    <button type="button" className="outline" disabled={busy} onClick={() => void change(toggle)}>
     {subscription ? 'Turn off browser notifications' : 'Turn on browser notifications'}
    </button> :
    <p>{pushKey ? 'Browser notifications are unavailable in this browser.' : 'Browser notifications are unavailable on this server.'}</p>}
   {error && <p role="alert">{error}</p>}
   {status && <p role="status">{status}</p>}
  </div>
 </details>;
}
