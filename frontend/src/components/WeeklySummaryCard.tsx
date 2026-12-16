import {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {getLatestWeeklySummary, type WeeklySummary} from '../api/weeklySummary';
import {durationName, fitnessLine, goalLine, hoursAndMinutes, localDate, SESSION_STATUS, weekHeadline} from '../utils/weeklySummary';
import './weeklyRideSummary.css';

const shortDay = new Intl.DateTimeFormat(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
const day = (iso: string) => shortDay.format(localDate(iso));
const calendarPath = (item: {date: string; workout_id: number}) => `/calendar?date=${item.date}#calendar-workout-${item.workout_id}`;

// The rider's latest weekly summary (services/weekly_summary.py), when they chose to see it on Today.
export default function WeeklySummaryCard() {
 const [summary, setSummary] = useState<WeeklySummary | null>(null);
 const [error, setError] = useState('');
 const [attempt, setAttempt] = useState(0);

 useEffect(() => {
  let current = true;
  setError('');
  getLatestWeeklySummary().then(latest => { if (current) setSummary(latest); })
   .catch(err => { if (current) setError(`Couldn’t load your weekly summary: ${err.message}`); });
  return () => { current = false; };
 }, [attempt]);

 if (error) return <section className="weekly-rides" aria-label="Weekly summary">
  <div className="weekly-rides-error">
   <p role="status">{error}</p>
   <button type="button" className="outline" onClick={() => setAttempt(value => value + 1)}>Try again</button>
  </div>
 </section>;
 if (!summary) return null;
 return <section className="weekly-rides" aria-labelledby="weekly-summary-heading">
  <span className="kicker">Your week, {day(summary.week_start)} to {day(summary.week_end)}</span>
  <h2 id="weekly-summary-heading">{weekHeadline(summary)}</h2>
  {summary.fitness && <p>{fitnessLine(summary.fitness)}</p>}
  {summary.key_sessions.length > 0 && <>
   <h3>Key sessions</h3>
   <ul>{summary.key_sessions.map(item => <li key={item.workout_id}>
    {SESSION_STATUS[item.status]}: <Link to={item.ride_id ? `/activities/${item.ride_id}` : calendarPath(item)}>{item.name}</Link> ({day(item.date)})
   </li>)}</ul>
  </>}
  {summary.new_bests.length > 0 && <>
   <h3>New bests</h3>
   <ul>{summary.new_bests.map(best => <li key={best.seconds}>
    {durationName(best.seconds)}: <Link to={`/activities/${best.ride_id}`}>{best.watts} W</Link>{best.previous_watts ? ` (was ${best.previous_watts} W)` : ''}
   </li>)}</ul>
  </>}
  {!!summary.unanalysed_rides && <p>New bests aren’t shown until your earlier Strava rides are analysed for power ({summary.unanalysed_rides} to go).</p>}
  {summary.goal && <p>Goal: {goalLine(summary.goal, day)}</p>}
  <h3>Next week’s key sessions</h3>
  {summary.next_key_sessions.length ? <ul>{summary.next_key_sessions.map(item => <li key={item.workout_id}>
   {day(item.date)}: <Link to={calendarPath(item)}>{item.name}</Link> ({hoursAndMinutes(item.minutes)})
  </li>)}</ul> : <p>None planned yet.</p>}
 </section>;
}
