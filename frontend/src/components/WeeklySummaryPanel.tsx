import {useEffect, useState} from 'react';
import {getWeeklySummary, setWeeklySummary, type WeeklySummarySettings} from '../api/weeklySummary';

const CHOICES: ['today' | 'email', string][] = [
 ['today', 'Show it on Today'],
 ['email', 'Email it to me'],
];

// Opt-in weekly summary, made on Sunday evening in the rider's time zone (see services/weekly_summary.py).
export default function WeeklySummaryPanel() {
 const [settings, setSettings] = useState<WeeklySummarySettings | null>(null);
 const [loadError, setLoadError] = useState('');
 const [attempt, setAttempt] = useState(0);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [status, setStatus] = useState('');

 useEffect(() => {
  let current = true;
  setLoadError('');
  getWeeklySummary().then(reply => { if (current) setSettings(reply); })
   .catch(err => { if (current) setLoadError(`Couldn’t load your weekly summary settings: ${err.message}`); });
  return () => { current = false; };
 }, [attempt]);

 async function change(choice: 'today' | 'email', enabled: boolean) {
  setBusy(true); setError(''); setStatus('');
  try { setSettings(await setWeeklySummary(choice, enabled)); setStatus('Weekly summary settings saved.'); }
  catch (err) { setError(err instanceof Error ? err.message : 'Couldn’t update the weekly summary.'); }
  finally { setBusy(false); }
 }

 const heading = <h2 id="weekly-summary-settings-heading">Weekly summary</h2>;
 if (loadError) return <section className="profile-panel" aria-labelledby="weekly-summary-settings-heading">
  {heading}
  <p role="status">{loadError}</p>
  <button type="button" className="outline" onClick={() => setAttempt(value => value + 1)}>Try again</button>
 </section>;
 if (!settings) return null;
 return <section className="profile-panel" aria-labelledby="weekly-summary-settings-heading">
  {heading}
  <p>Each Sunday between 7 pm and midnight in your time zone: hours and training load ridden against your plan, the change in fitness, key sessions done or missed, new bests, your goal’s progress and next week’s key sessions. Nothing is sent while you’re marked sick or injured.</p>
  <fieldset disabled={busy} className="profile-fields">
   {CHOICES.map(([choice, label]) => <label key={choice} className="profile-confirm">
    <input type="checkbox" checked={settings[choice]} onChange={event => void change(choice, event.target.checked)}/>{label}
   </label>)}
  </fieldset>
  {(settings.today || settings.email) && !settings.health_consent && <p>Turn on training data consent on this page to get your weekly summary.</p>}
  {settings.email && !settings.email_verified && <p>Confirm your login email to get the summary by email.</p>}
  {error && <p role="alert" className="profile-error">{error}</p>}
  {status && <p role="status">{status}</p>}
 </section>;
}
