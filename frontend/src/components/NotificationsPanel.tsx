import {useEffect, useRef, useState} from 'react';
import {confirmNotificationSettings, getNotificationSettings, setNotificationSwitch, type NotificationSettings, type NotificationSwitch} from '../api/notifications';
import {announceSetupChanged} from '../api/guides';
import {useBrowserAlerts} from '../hooks/useBrowserAlerts';

type Group = {legend: string; about: string; switches: [NotificationSwitch, string][]};

const GROUPS: Group[] = [
 {legend: 'Workout reminders',
  about: 'The session’s name, duration, targets and carbohydrate target, in your time zone: the morning one between 6 and 11 am, the evening one between 7 and 10 pm. Nothing is sent on rest days, once the session is done, on dates you blocked, or while you’re marked sick or injured.',
  switches: [
   ['workout_morning', 'Each morning, remind me of the day’s workout'],
   ['workout_evening', 'The evening before a long or key session, remind me of it'],
   ['workout_email', 'By email'],
   ['workout_push', 'By browser notification'],
  ]},
 {legend: 'Weekly summary',
  about: 'Each Sunday between 7 pm and midnight in your time zone: hours and training load ridden against your plan, the change in fitness, key sessions done or missed, new bests, your goal’s progress and next week’s key sessions. Nothing is sent while you’re marked sick or injured.',
  switches: [
   ['summary_today', 'Show it on Today'],
   ['summary_email', 'Email it to me'],
  ]},
 {legend: 'Coaching messages and announcements',
  about: 'Updates from your coaches never include the message itself, only how many arrived and a link.',
  switches: [
   ['message_email', 'Daily email when my coaches send updates'],
   ['message_push', 'Browser notification when my coaches send updates'],
  ]},
 {legend: 'Bike service reminders',
  about: 'When a part on an active bike reaches or nears its service limit, once for each limit.',
  switches: [
   ['bike_email', 'Email me when a part is due for service'],
   ['bike_push', 'Browser notification when a part is due for service'],
  ]},
 {legend: 'Goal progress',
  about: 'When your goal is reached, falls from on track to behind, or has a month left, once for each change, with your current value, the target and a link to the goal. Nothing is sent without training data consent.',
  switches: [
   ['goal_email', 'Email me about my goal’s progress'],
   ['goal_push', 'Browser notification about my goal’s progress'],
  ]},
];

const COACH_GROUP: Group = {legend: 'Your athletes', about: 'Goal notices come when an athlete’s goal is reached, falls behind or has a month left, and only while they share their training data with you.', switches: [
 ['coach_email', 'Email me in the morning when an athlete needs attention (only on days with something to act on)'],
 ['athlete_goal_email', 'Email me about my athletes’ goal progress'],
 ['athlete_goal_push', 'Browser notification about my athletes’ goal progress'],
]};

const EMAILS: NotificationSwitch[] = ['workout_email', 'summary_email', 'message_email', 'bike_email', 'goal_email', 'coach_email', 'athlete_goal_email'];

// Every email and browser notification in one place (backend services/notifications.py); each email links here.
export default function NotificationsPanel() {
 const [settings, setSettings] = useState<NotificationSettings | null>(null);
 const [loadError, setLoadError] = useState('');
 const [attempt, setAttempt] = useState(0);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [status, setStatus] = useState('');
 const section = useRef<HTMLElement>(null);
 const {browserSupportsPush, subscription, toggle} = useBrowserAlerts(settings?.push_public_key ?? '');

 useEffect(() => {
  let current = true;
  setLoadError('');
  getNotificationSettings().then(reply => { if (current) setSettings(reply); })
   .catch(err => { if (current) setLoadError(`Couldn’t load your notification settings: ${err.message}`); });
  return () => { current = false; };
 }, [attempt]);

 // An email's settings link opens /profile#notifications; the section only exists once its settings load.
 const loaded = settings !== null;
 useEffect(() => {
  if (loaded && window.location.hash === '#notifications') section.current?.scrollIntoView();
 }, [loaded]);

 async function change(action: () => Promise<string>) {
  setBusy(true); setError(''); setStatus('');
  try { setStatus(await action()); }
  catch (err) { setError(err instanceof Error ? err.message : 'Couldn’t update your notifications.'); }
  finally { setBusy(false); }
 }

 // Either finishes the Guides step, so its checklist checks again.
 const save = (request: () => Promise<NotificationSettings>) =>
  void change(async () => { setSettings(await request()); announceSetupChanged(); return 'Notification settings saved.'; });
 const flip = (name: NotificationSwitch, enabled: boolean) => save(() => setNotificationSwitch(name, enabled));

 const heading = <h2 id="notifications-heading">Notifications</h2>;
 if (loadError) return <section id="notifications" className="profile-panel" aria-labelledby="notifications-heading">
  {heading}
  <p role="status">{loadError}</p>
  <button type="button" className="outline" onClick={() => setAttempt(value => value + 1)}>Try again</button>
 </section>;
 if (!settings) return null;
 const groups = settings.coach_email === undefined ? GROUPS : [...GROUPS, COACH_GROUP];
 const emailsOff = settings.all_emails_off;
 const wantsEmail = EMAILS.some(name => settings[name]);
 const wantsPush = settings.message_push || settings.bike_push || settings.goal_push || settings.athlete_goal_push || (settings.workout_push && (settings.workout_morning || settings.workout_evening));
 const workoutOn = settings.workout_morning || settings.workout_evening;
 return <section id="notifications" ref={section} className="profile-panel" aria-labelledby="notifications-heading">
  {heading}
  <p>Every email and browser notification SurgeIQ Lab can send you. Account emails, such as email confirmation and password reset links, always arrive.</p>
  <fieldset disabled={busy} className="profile-fields notification-group">
   <label className="profile-confirm">
    <input type="checkbox" checked={emailsOff} onChange={event => flip('all_emails_off', event.target.checked)}/>
    Turn off all emails
   </label>
  </fieldset>
  {emailsOff && <p>No notification emails are sent. Your email choices below are kept and come back when you turn emails on again.</p>}
  {!emailsOff && wantsEmail && !settings.email_verified && <p>Confirm your login email to get notifications by email.</p>}
  {groups.map(group => <fieldset key={group.legend} disabled={busy} className="profile-fields notification-group">
   <legend>{group.legend}</legend>
   {group.about && <p>{group.about}</p>}
   {group.switches.map(([name, label]) => <label key={name} className="profile-confirm">
    <input type="checkbox" checked={Boolean(settings[name])} disabled={emailsOff && EMAILS.includes(name)}
     onChange={event => flip(name, event.target.checked)}/>{label}
   </label>)}
  </fieldset>)}
  {workoutOn && !settings.workout_email && !settings.workout_push && <p>Choose email or browser notifications for workout reminders, or none is sent.</p>}
  {workoutOn && settings.workout_email && emailsOff && !settings.workout_push && <p>All emails are off, so no workout reminder is sent.</p>}
  {(settings.summary_today || settings.summary_email) && !settings.health_consent && <p>Turn on training data consent on this page to get your weekly summary.</p>}
  {(settings.goal_email || settings.goal_push) && !settings.health_consent && <p>Turn on training data consent on this page to get goal progress notices.</p>}
  <h3 className="notification-browser">Browser notifications in this browser</h3>
  {browserSupportsPush && (settings.push_public_key || subscription) ? <>
   <p>{subscription ? 'This browser gets the browser notifications you chose above.'
    : wantsPush ? 'Turn them on in each browser where you want them.' : 'Choose a browser notification above, then turn them on here.'}</p>
   <button type="button" className="outline" disabled={busy} onClick={() => void change(toggle)}>
    {subscription ? 'Turn off browser notifications here' : 'Turn on browser notifications here'}
   </button>
  </> : <p>{settings.push_public_key ? 'Browser notifications are unavailable in this browser.' : 'Browser notifications are unavailable on this server.'}</p>}
  {!settings.confirmed && <p>
   <button type="button" className="outline" disabled={busy} onClick={() => save(confirmNotificationSettings)}>Keep these settings</button>
  </p>}
  {error && <p role="alert" className="profile-error">{error}</p>}
  {status && <p role="status">{status}</p>}
 </section>;
}
