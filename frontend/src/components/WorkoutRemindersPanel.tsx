import {useEffect, useState} from 'react';
import {getWorkoutReminders, setWorkoutReminder, type ReminderChoice, type WorkoutReminderSettings} from '../api/workoutReminders';
import {useBrowserAlerts} from '../hooks/useBrowserAlerts';

const CHOICES: [ReminderChoice, string][] = [
 ['morning', 'Each morning, remind me of the day’s workout'],
 ['evening', 'The evening before a long or key session, remind me of it'],
 ['email', 'By email'],
 ['push', 'By browser notification'],
];

// Opt-in reminders of the planned workout, sent in the rider's time zone (see services/workout_reminders.py).
export default function WorkoutRemindersPanel() {
 const [settings, setSettings] = useState<WorkoutReminderSettings | null>(null);
 const [loadError, setLoadError] = useState('');
 const [attempt, setAttempt] = useState(0);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [status, setStatus] = useState('');
 const {browserSupportsPush, subscription, toggle} = useBrowserAlerts(settings?.push_public_key ?? '');

 useEffect(() => {
  let current = true;
  setLoadError('');
  getWorkoutReminders().then(reply => { if (current) setSettings(reply); })
   .catch(err => { if (current) setLoadError(`Couldn’t load your workout reminders: ${err.message}`); });
  return () => { current = false; };
 }, [attempt]);

 async function change(action: () => Promise<string>) {
  setBusy(true); setError(''); setStatus('');
  try { setStatus(await action()); }
  catch (err) { setError(err instanceof Error ? err.message : 'Couldn’t update workout reminders.'); }
  finally { setBusy(false); }
 }

 const heading = <h2 id="workout-reminders-heading">Workout reminders</h2>;
 if (loadError) return <section className="profile-panel" aria-labelledby="workout-reminders-heading">
  {heading}
  <p role="status">{loadError}</p>
  <button type="button" className="outline" onClick={() => setAttempt(value => value + 1)}>Try again</button>
 </section>;
 if (!settings) return null;
 const on = settings.morning || settings.evening;
 return <section className="profile-panel" aria-labelledby="workout-reminders-heading">
  {heading}
  <p>Each reminder gives the session’s name, duration, targets and carbohydrate target, in your time zone: the morning one between 6 and 11 am, the evening one between 7 and 10 pm. Nothing is sent on rest days, once the session is done, on dates you blocked, or while you’re marked sick or injured.</p>
  <fieldset disabled={busy} className="profile-fields">
   {CHOICES.map(([choice, label]) => <label key={choice} className="profile-confirm">
    <input type="checkbox" checked={settings[choice]} onChange={event => {
     const enabled = event.target.checked;
     void change(async () => { setSettings(await setWorkoutReminder(choice, enabled)); return 'Reminder settings saved.'; });
    }}/>{label}
   </label>)}
  </fieldset>
  {on && settings.email && !settings.email_verified && <p>Confirm your login email to get reminders by email.</p>}
  {on && !settings.email && !settings.push && <p>Choose email or browser notifications, or no reminder is sent.</p>}
  {settings.push && (browserSupportsPush && (settings.push_public_key || subscription) ?
   <button type="button" className="outline" disabled={busy} onClick={() => void change(toggle)}>
    {subscription ? 'Turn off browser notifications here' : 'Turn on browser notifications here'}
   </button> :
   <p>{settings.push_public_key ? 'Browser notifications are unavailable in this browser.' : 'Browser notifications are unavailable on this server.'}</p>)}
  {error && <p role="alert" className="profile-error">{error}</p>}
  {status && <p role="status">{status}</p>}
 </section>;
}
