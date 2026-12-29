import BusyButton from '../components/BusyButton';
import type {Athlete, WeightUnit} from '../types/types';
import React, {useEffect, useRef, useState} from 'react';
import {apiFetch, API_BASE, setCsrfToken} from '../api';
import {browserTimeZone, ensureTimeZone, timeZoneOptions} from '../utils/timeZone';
import {getStravaStatus} from '../api/strava';
import EstimatedCategory from '../components/EstimatedCategory';
import MyCoachesPanel from '../components/MyCoachesPanel';
import SharedLinksPanel from '../components/SharedLinksPanel';
import NotificationsPanel from '../components/NotificationsPanel';
import BikesPanel from '../components/BikesPanel';
import PrivacyPanel from '../components/PrivacyPanel';
import {displayWeight, MAX_WEIGHT_KG, MIN_WEIGHT_KG, weightInKilograms} from '../utils/weight';
import HeartRateZoneField from '../components/HeartRateZoneField';
import {STRAVA_ENABLED} from '../features';

// What the picker starts on: the saved zone, else the browser's, else UTC, but only zones the server accepts.
const initialZone = (saved: string | undefined, zones: string[]) =>
 [saved, browserTimeZone()].find(zone => zone && zones.includes(zone)) || 'UTC';

export default function Profile({onSaved, onActivities}: {onSaved: (athlete: Athlete) => void; onActivities: () => void}) {
 const [profile, setProfile] = useState<Athlete | null>(null);
 const [weightUnit, setWeightUnit] = useState<WeightUnit>('kg');
 const [weightKg, setWeightKg] = useState<number | null>(null);
 const [weightInput, setWeightInput] = useState('');
 const [account, setAccount] = useState<{email: string; username: string; email_verified?: boolean; health_consent?: boolean; coach_route_sharing?: boolean} | null>(null);
 const [accountMessage, setAccountMessage] = useState('');
 const [accountError, setAccountError] = useState('');
 const [connection, setConnection] = useState<{connected: boolean; strava_athlete_id: number | null} | null>(null);
 const [error, setError] = useState('');
 const [message, setMessage] = useState('');
 const [busy, setBusy] = useState(false);
 const [loading, setLoading] = useState(true);
 const [zones, setZones] = useState<string[]>([]);
 const [zonesError, setZonesError] = useState(false);
 const [zoneTouched, setZoneTouched] = useState(false);
 const loadZones = () => {
  setZonesError(false);
  timeZoneOptions().then(setZones).catch(() => setZonesError(true));
 };

 // FTP and weight can't be saved without training data consent; the server refuses them too.
 const noConsent = account?.health_consent === false;
 // The limits apply to a new weight only: one saved before they existed must not block other profile changes.
 const weightEdited = weightKg !== (profile?.weight_kg ?? null);

 function loadWeight(athlete: Athlete) {
  const unit = athlete.weight_unit ?? 'kg';
  const kilograms = athlete.weight_kg ?? null;
  setWeightUnit(unit);
  setWeightKg(kilograms);
  setWeightInput(kilograms === null ? '' : String(displayWeight(kilograms, unit)));
 }

 async function load() {
  setLoading(true);
  setError('');
  try {
   const [profiles, session, strava] = await Promise.all([
    apiFetch(API_BASE + '/athletes/').then(r => r.json()),
    apiFetch(API_BASE + '/auth/session/').then(r => r.json()),
    getStravaStatus(),
   ]);
   if (!profiles.length) throw new Error('Your athlete profile could not be loaded.');
   // Nothing saved yet: fill it from the browser first, so the picker shows what's stored.
   const loaded = profiles[0].timezone ? profiles[0] : {...profiles[0], timezone: (await ensureTimeZone()).timezone};
   setProfile(loaded);
   loadWeight(loaded);
   // The picker lists only zones the server accepts; until they load it shows the current one.
   loadZones();
   setAccount(session.user);
   setConnection(strava);
  } catch (err) { setError(err.message); }
  finally { setLoading(false); }
 }
 useEffect(() => {load();}, []);

 // After a consent or sharing change, without reloading the page. The consent reply carries the profile as it now
 // stands, applied at once: a withdrawal deletes FTP, weight and zones, and the form mustn't keep or resend them even
 // if a re-read below fails.
 const accountChanges = useRef(0);   // replies asked for before the latest change are out of date
 const replacedProfiles = useRef(0);   // sharing changes don't replace the profile
 const refreshAccount = (consent?: boolean, athlete?: Athlete) => {
  const change = ++accountChanges.current;
  if (consent !== undefined) setAccount(current => current && {...current, health_consent: consent});
  if (consent === false) setConnection({connected: false, strava_athlete_id: null});
  if (athlete) {
   replacedProfiles.current++;
   setProfile(athlete);
   loadWeight(athlete);
   onSaved(athlete);
  }
  Promise.all([apiFetch(API_BASE + '/auth/session/').then(r => r.json()), getStravaStatus()])
   .then(([session, strava]) => {
    if (change !== accountChanges.current) return;
    setAccount(session.user);
    setConnection(strava);
   }).catch(() => {});
 };

 async function changeEmail(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const fields = new FormData(form);
  setBusy(true);
  setAccountError('');
  setAccountMessage('');
  try {
   const data = await apiFetch(API_BASE + '/auth/session/', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({action: 'change_email', email: fields.get('email'), password: fields.get('password')}),
   }).then(r => r.json());
   setCsrfToken(data.csrf_token);
   setAccount(current => ({...data.user, health_consent: current?.health_consent ?? data.user.health_consent}));
   window.dispatchEvent(new CustomEvent('session-updated', {detail: data.user}));
   form.reset();
   setAccountMessage('Your login email has been updated. Check that inbox for a confirmation link.');
  } catch (err) {setAccountError(err.message);}
  finally {setBusy(false);}
 }

 async function save(event) {
  event.preventDefault();
  setBusy(true);
  setError('');
  setMessage('');
  const replaced = replacedProfiles.current;
  const fields = new FormData(event.currentTarget);
  const thresholdHr = fields.get('threshold_hr') ? Number(fields.get('threshold_hr')) : null;
  const payload = {
   name: String(fields.get('name') || '').trim(),
   gender: fields.get('gender'),
   ...(noConsent ? {} : {
    performance_data_confirmed: fields.get('performance_data_confirmed') === 'on',
    ftp: Number(fields.get('ftp')),
    // Pounds shown to two decimals can land just outside a limit, so an edited weight is held to it.
    weight_kg: weightKg === null || !weightEdited ? weightKg : Math.min(MAX_WEIGHT_KG, Math.max(MIN_WEIGHT_KG, weightKg)),
   }),
   ...(profile.consent_stamp ? {consent_stamp: profile.consent_stamp} : {}),
   weight_unit: weightUnit,
   // Only when changed, so saving other details never touches zones set in another tab.
   ...(thresholdHr !== (profile.heart_rate_zones?.threshold_hr ?? null) ? {threshold_hr: thresholdHr} : {}),
   weekly_hours: Number(fields.get('weekly_hours')),
   primary_goal: String(fields.get('primary_goal') || '').trim(),
   a_race_date: fields.get('a_race_date') || null,
   distance_unit: fields.get('distance_unit'),
   home_location: String(fields.get('home_location') || '').trim(),
   // Only when the rider touched the picker, so saving other details (say from an
   // older tab) never overwrites a zone saved elsewhere. An empty zone is filled
   // from the browser automatically (ensureTimeZone).
   ...(zoneTouched && fields.has('timezone') ? {timezone: String(fields.get('timezone'))} : {}),
  };
  try {
   const updated = await apiFetch(API_BASE + '/athletes/' + profile.id + '/', {
    method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload),
   }).then(r => r.json());
   // Untouched picker and still nothing saved: store the zone shown through the
   // fill-only-if-empty endpoint, so it can never overwrite one saved elsewhere.
   if (!zoneTouched && !updated.timezone && fields.has('timezone')) {
    updated.timezone = (await ensureTimeZone(String(fields.get('timezone')))).timezone;
   }
   setZoneTouched(false);
   if (replaced === replacedProfiles.current) {   // else consent changed meanwhile, and its reply is the newer profile
    setProfile(updated);
    loadWeight(updated);
    onSaved(updated);
   }
   setMessage('Your profile has been saved.');
  } catch (err) {setError(err.message);}
  finally {setBusy(false);}
 }

 return <section className="profile-page">
  <header><div><span className="kicker">YOUR ACCOUNT</span><h1>My profile</h1><p>Keep your athlete details and training goals up to date.</p></div></header>
  {loading ? <p role="status">Loading your profile…</p> : <>
   {error && <p className="profile-error" role="alert">{error}</p>}
   {!profile ? <button onClick={load}>Try again</button> : <div className="profile-layout">
    <form className="profile-panel" onSubmit={save}>
     <h2>Athlete details</h2>
     <p>Your FTP, weight, and available hours help personalize your training.</p>
     <fieldset disabled={busy} className="profile-fields">
      <label>Display name<input name="name" defaultValue={profile.name} required maxLength={120} autoComplete="name" /></label>
      <label>Gender (optional)<select name="gender" defaultValue={profile.gender || ''}>
       <option value="">Not specified</option>
       <option value="woman">Woman</option>
       <option value="man">Man</option>
       <option value="nonbinary">Non-binary</option>
       <option value="self_described">Self-described</option>
       <option value="undisclosed">Prefer not to say</option>
      </select></label>
      <label>FTP (watts)<input key={`${noConsent} ${profile.ftp}`} name="ftp" type="number" defaultValue={noConsent ? '' : profile.ftp} disabled={noConsent} required min={1} max={2000} step={1} /></label>
      <label>Weight units<select value={weightUnit} onChange={event => {
       const unit = event.target.value as WeightUnit;
       setWeightUnit(unit);
       setWeightInput(weightKg === null ? '' : String(displayWeight(weightKg, unit)));
      }}>
       <option value="kg">Kilograms (kg)</option>
       <option value="lb">Pounds (lb)</option>
      </select></label>
      <label>Weight ({weightUnit})<input type="number" value={noConsent ? '' : weightInput} disabled={noConsent} required
       min={weightEdited ? displayWeight(MIN_WEIGHT_KG, weightUnit) : undefined}
       max={weightEdited ? displayWeight(MAX_WEIGHT_KG, weightUnit) : undefined} step="any"
       onChange={event => {
        setWeightInput(event.target.value);
        const value = event.target.valueAsNumber;
        setWeightKg(Number.isFinite(value) ? weightInKilograms(value, weightUnit) : null);
       }}/></label>
      {noConsent && <p>To add your FTP or weight, first give consent under Privacy &amp; data on this page.</p>}
      <HeartRateZoneField key={String(noConsent)} saved={profile.heart_rate_zones}/>
      <label>Distance units<select name="distance_unit" defaultValue={profile.distance_unit ?? 'km'}>
       <option value="km">Kilometers (km)</option>
       <option value="mi">Miles (mi)</option>
      </select></label>
      <label>Training hours per week<input name="weekly_hours" type="number" defaultValue={profile.weekly_hours} required min={0} max={168} step="any" /></label>
      <label>Primary goal<input name="primary_goal" defaultValue={profile.primary_goal} required maxLength={120} placeholder="e.g. Gran Fondo" /></label>
      <label>Target race date (optional)<input name="a_race_date" type="date" defaultValue={profile.a_race_date || ''} /></label>
      <label>Home location (optional)<input name="home_location" defaultValue={profile.home_location || ''} maxLength={120} placeholder="e.g. Denver, CO" /></label>
      <label>Time zone
       {zonesError ? (
        <span role="alert">Time zones couldn’t be loaded. <button type="button" className="outline" onClick={loadZones}>Try again</button></span>
       ) : zones.length === 0 ? <span>Loading time zones…</span> : (
        // Only zones the server accepts (UTC among them); the saved or browser zone is preselected when it's one of them.
        // Keyed by the saved zone, so after any save it shows what is actually stored.
        <select key={profile.timezone || 'unset'} name="timezone" defaultValue={initialZone(profile.timezone, zones)} onChange={() => setZoneTouched(true)}>
         {zones.map(zone => <option key={zone} value={zone}>{zone.replace(/_/g, ' ')}</option>)}
        </select>
       )}
       <small>Sets when a day starts and ends for you, e.g. for challenges.</small>
      </label>
      <label className="profile-confirm"><input key={`${noConsent} ${profile.performance_data_confirmed}`} name="performance_data_confirmed" type="checkbox" disabled={noConsent} defaultChecked={profile.performance_data_confirmed} />I confirm my FTP and weight reflect my current performance.</label>
     </fieldset>
     <div className="profile-actions"><BusyButton type="submit" aria-busy={busy} disabled={busy}>Save changes</BusyButton><span role="status">{message}</span></div>
    </form>
    <div className="profile-summary">
     <EstimatedCategory profile={profile} />
     {profile?.role === 'athlete' && <MyCoachesPanel/>}
     <NotificationsPanel/>
     <BikesPanel/>
     <SharedLinksPanel/>
     <section className="profile-panel"><h2>Account</h2>
      <p>Login email</p><strong>{account?.email || 'Not added yet'}</strong>
      {account && !account.email && <p>You sign in with the username <strong>{account.username}</strong>. Add an email address to sign in with it instead.</p>}
      <p>Only you can see your login email. Coaches and other riders see your display name, which you can change without changing your login.</p>
      <form onSubmit={changeEmail}>
       <fieldset disabled={busy} className="profile-fields">
        <label>{account?.email ? 'New login email' : 'Email address'}<input name="email" type="email" required maxLength={150} autoComplete="email" autoCapitalize="none" spellCheck={false} placeholder="you@example.com" /></label>
        <label>Current password<input name="password" type="password" required autoComplete="current-password" /></label>
       </fieldset>
       <div className="profile-actions"><button type="submit" disabled={busy}>{account?.email ? 'Change email' : 'Add email'}</button><span role="status">{accountMessage}</span></div>
       {accountError && <p className="profile-error" role="alert">{accountError}</p>}
      </form>
     </section>
     {(STRAVA_ENABLED || connection?.connected) && <section className="profile-panel"><h2>Strava connection</h2><strong className={connection?.connected ? 'profile-connected' : ''}>{connection?.connected ? 'Connected' : 'Not connected'}</strong>
      <p>{connection?.connected ? 'Your Strava rides are linked to this account.' : 'Connect Strava to import rides into your training profile.'}</p>
      {connection?.connected && <p>Strava athlete ID: {connection.strava_athlete_id}</p>}
      <button type="button" className="outline" onClick={onActivities}>{connection?.connected ? 'Manage connection' : 'Connect Strava'}</button>
     </section>}
     <PrivacyPanel account={account} consentStamp={profile.consent_stamp} onChanged={refreshAccount} />
    </div>
   </div>}
  </>}
 </section>;
}
