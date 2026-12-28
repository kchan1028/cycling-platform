import type {ChallengeEvent, LeaderboardEntry} from '../types/types';
import React, {useEffect, useState} from 'react';
import {API_BASE, apiFetch} from '../api';
import {ensureTimeZone} from '../utils/timeZone';
import {dateKey, formatDay} from '../utils/calendarDates';

const tracks = ['all', 'sprint', 'anaerobic', 'vo2max', 'threshold', 'endurance', 'durability', 'repeatability'];
// "Today" for start dates, status, joining and scoring is worked out on the
// server from each rider's time zone in Profile.
const challengesUrl = (path: string) => `${API_BASE}/challenges/${path}`;

export default function Challenges() {
 // Today as the API counts it (the rider's stored zone), for the form's default dates.
 const [today, setToday] = useState('');   // '' until the server's date arrives
 const [events, setEvents] = useState<ChallengeEvent[]>([]);
 const [selected, setSelected] = useState<ChallengeEvent | null>(null);
 const [board, setBoard] = useState<LeaderboardEntry[] | null>(null);
 const [error, setError] = useState('');
 const [busy, setBusy] = useState(false);
 const [loading, setLoading] = useState(true);
 const [creating, setCreating] = useState(false);
 async function load() {
  setLoading(true);
  try {
   const {today: riderToday} = await ensureTimeZone();   // so the list and the form use the rider's own "today"
   setToday(riderToday || dateKey(new Date()));   // device date only if the server couldn't be reached
   setEvents(await apiFetch(challengesUrl('')).then(r => r.json()));
  }
  catch (err) {setError(err.message);}
  finally {setLoading(false);}
 }
 useEffect(() => {load();}, []);
 useEffect(() => {
  if (!selected) return;
  let active = true;
  setBoard(null);
  apiFetch(challengesUrl(selected.id + '/leaderboard/')).then(r => r.json())
   .then(data => {if (active) setBoard(data.entries);})
   .catch(err => {if (active) {setError(err.message); setBoard([]);}});
  return () => {active = false;};
 }, [selected]);
 // Opening the form asks the server for today again, so a page left open past
 // midnight doesn't offer yesterday.
 async function toggleForm() {
  if (creating) { setCreating(false); return; }
  setToday(''); setCreating(true);
  const {today: riderToday} = await ensureTimeZone();
  setToday(riderToday || dateKey(new Date()));
 }
 async function create(event) {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.currentTarget));
  setBusy(true); setError('');
  try {
   const result = await apiFetch(challengesUrl(''), {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)}).then(r => r.json());
   setCreating(false); setSelected(result); await load();
  } catch (err) {setError(err.message);}
  finally {setBusy(false);}
 }
 async function register(event) {
  setBusy(true); setError('');
  try {
   const result = await apiFetch(challengesUrl(event.id + '/registration/'), {method: event.registered ? 'DELETE' : 'POST'}).then(r => r.json());
   setSelected(result); await load();
  } catch (err) {setError(err.message);}
  finally {setBusy(false);}
 }
 return <section className="challenges-page">
  <header><div><span className="kicker">TRAIN TOGETHER</span><h1>Challenges</h1><p>Create an event, register, and earn a place on the leaderboard.</p></div><button onClick={toggleForm}>{creating ? 'Close form' : 'Create challenge'}</button></header>
  <p className="challenge-rules">25 XP per confirmed training day per selected track, from your registration date through the event end date. Your profile time zone decides your registration date and whether an event is still open; points come from the dates of your completed workouts. Same-day duplicates in a track count once. Scores use self-reported completions and recalculate when workouts change. Ties share a rank.</p>
  <p className="challenge-rules">Events are visible to signed-in athletes. Registering shares your display name and event XP on the leaderboard. Creating an event does not register you automatically.</p>
  {error && <p role="alert" className="profile-error">{error}</p>}
  {creating && !today && <p role="status">Loading today’s date…</p>}
  {creating && today && <form className="profile-panel challenge-form" onSubmit={create}>
   <h2>Create challenge</h2><fieldset className="profile-fields" disabled={busy}>
    <label>Name<input name="name" required maxLength={120}/></label>
    <label>Track<select name="track">{tracks.map(track => <option key={track} value={track}>{track === 'all' ? 'All seven tracks' : track.toUpperCase()}</option>)}</select></label>
    <label>Starts on<input name="starts_on" type="date" required defaultValue={today}/></label>
    <label>Ends on<input name="ends_on" type="date" required defaultValue={today}/></label>
    <label>Description<input name="description" maxLength={2000}/></label>
   </fieldset><button disabled={busy}>{busy ? 'Creating…' : 'Create event'}</button>
  </form>}
  <div className="challenge-layout"><section aria-label="Challenge events">
   <button className="outline" disabled={loading || busy} onClick={() => {setError(''); load(); if (selected) setSelected({...selected});}}>Refresh</button>
   {loading ? <p role="status">Loading events…</p> : events.length === 0 ? <p>No challenges yet. Create the first one.</p> : events.map(event => <article className="profile-panel challenge-event" key={event.id}>
    <span className="kicker">{event.status} · {event.track === 'all' ? 'All tracks' : event.track}</span><h2>{event.name}</h2><p>{event.description}</p><p>{formatDay(event.starts_on)} – {formatDay(event.ends_on)} · {event.participant_count} registered</p>
    <div className="challenge-actions"><button className="outline" onClick={() => {setError(''); setSelected({...event});}}>View leaderboard</button><button disabled={busy || (!event.registered && event.status === 'ended')} onClick={() => register(event)}>{event.registered ? 'Leave challenge' : event.status === 'ended' ? 'Registration closed' : 'Register'}</button></div>
   </article>)}
  </section><section className="profile-panel challenge-board" aria-label="Challenge leaderboard">
   <h2>{selected ? selected.name : 'Leaderboard'}</h2>
   {!selected ? <p>Select a challenge to see registered athletes.</p> : board === null ? <p role="status">Loading leaderboard…</p> : board.length === 0 ? <p>No registered athletes yet.</p> : <table className="category-bands"><thead><tr><th>Rank</th><th>Athlete</th><th>XP</th></tr></thead><tbody>{board.map(row => <tr key={row.registration_id}><td>{row.rank}</td><td>{row.name}{row.is_you ? ' (you)' : ''}</td><td>{row.xp}</td></tr>)}</tbody></table>}
  </section></div>
 </section>;
}
