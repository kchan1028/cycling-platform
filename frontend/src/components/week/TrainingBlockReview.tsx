import {useEffect, useState, type FormEvent} from 'react';
import {Link} from 'react-router-dom';
import {getTrainingBlockReview, type BlockReviewData, type BlockReviewExecution, type BlockReviewRange,
 type BlockReviewSession, type BlockReviewWeek} from '../../api/trainingWeek';
import {TargetTime} from '../RideIntervalAnalysis';
import {parseDateKey} from '../../utils/calendarDates';
import {formatMinutes, shortDate, weekRange} from './weekFormat';
import '../rideDetails.css';
import './trainingBlockReview.css';

const SESSION_STATUS: Record<BlockReviewSession['status'], string> = {
 completed: 'Completed', marked_complete: 'Marked complete', scheduled: 'Still scheduled',
 missed: 'Missed', removed: 'Removed from calendar',
};

const EXTRA_STATUS = {unplanned: 'Unplanned', added: 'Added after the saved plan', linked: 'Linked ride'};

const longDate = (key: string) => parseDateKey(key).toLocaleDateString(undefined, {
 month: 'short', day: 'numeric', year: 'numeric',
});
const duration = (seconds: number) => formatMinutes(Math.round(seconds / 60));
const blockValue = ({start, end}: BlockReviewRange) => `${start}/${end}`;
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
const percent = (part: number, whole: number) => `${Math.round(100 * part / whole)}%`;

function executionNote({intervals, easy}: BlockReviewExecution) {
 const notes = [];
 if (intervals?.status === 'no_usable_time') {
  notes.push('Analysed, with no usable time against a target');
 } else if (intervals) {
  const total = intervals.below_seconds + intervals.within_seconds + intervals.above_seconds;
  notes.push(`${percent(intervals.within_seconds, total)} of interval time in ${intervals.metric === 'power' ? 'power' : 'heart-rate'} target`);
 } else if (intervals === null) {
  notes.push('Interval time not analysed yet');
 }
 if (easy?.harder) notes.push(`Easy ride ridden harder than planned (${easy.reason})`);
 return notes.join(' · ');
}

export default function TrainingBlockReview({athleteId}: {athleteId?: number}) {
 const [open, setOpen] = useState(false);
 const [requested, setRequested] = useState<BlockReviewRange>({start: '', end: ''});
 const [data, setData] = useState<BlockReviewData>();
 const [dates, setDates] = useState<BlockReviewRange>({start: '', end: ''});
 const [error, setError] = useState('');
 const [loading, setLoading] = useState(false);

 useEffect(() => {
  if (!open) return;
  const controller = new AbortController();
  setLoading(true);
  setError('');
  getTrainingBlockReview(athleteId, requested, controller.signal).then(value => {
   if (controller.signal.aborted) return;
   setData(value);
   setDates({start: value.start, end: value.end});
  }).catch(error => {
   if (!controller.signal.aborted) setError(error.message);
  }).finally(() => {
   if (!controller.signal.aborted) setLoading(false);
  });
  return () => controller.abort();
 }, [athleteId, open, requested]);

 const selected = data?.blocks.find(block => block.start === data.start && block.end === data.end);
 const maxSeconds = Math.max(1, ...(data?.weeks.flatMap(week => [week.planned?.seconds ?? 0, week.actual.seconds]) ?? []));
 const maxLoad = Math.max(1, ...(data?.weeks.flatMap(week => [week.planned?.load ?? 0, week.actual.load ?? 0]) ?? []));
 const lastDay = data?.weeks.at(-1)?.end;

 function applyDates(event: FormEvent) {
  event.preventDefault();
  if (dates.start && dates.end) setRequested({...dates});
 }

 return <details className="wk-box training-block-review" onToggle={event => setOpen(event.currentTarget.open)}>
  <summary><strong>Training block review</strong></summary>
  {open && <>
   {error && <p role="alert" className="wk-warn">{error}</p>}
   {loading && <p role="status">Loading completed weeks…</p>}
   {!data && error && <button className="outline" type="button" onClick={() => setRequested({...requested})}>Retry review</button>}
   {data && <>
    <div className="block-review-controls">
     {!!data.blocks.length && <label>
      Completed season block
      <select value={selected ? blockValue(selected) : ''} disabled={loading}
       onChange={event => {
        const block = data.blocks.find(item => blockValue(item) === event.target.value);
        if (block) setRequested({start: block.start, end: block.end});
       }}>
       <option value="" disabled>Chosen weeks</option>
       {data.blocks.map(block => <option key={blockValue(block) + block.goal_date} value={blockValue(block)}>
        {block.label} · {longDate(block.start)}–{longDate(block.end)}
       </option>)}
      </select>
     </label>}
     <form onSubmit={applyDates}>
      <label>
       First week
       <input type="date" required max={data.latest_completed_date} value={dates.start}
        onChange={event => setDates({...dates, start: event.target.value})}/>
      </label>
      <label>
       Last week
       <input type="date" required min={dates.start} max={data.latest_completed_date} value={dates.end}
        onChange={event => setDates({...dates, end: event.target.value})}/>
      </label>
      <button className="outline" type="submit" disabled={loading}>Review weeks</button>
     </form>
    </div>
    <h3>{selected ? `${selected.label} block` : 'Completed weeks'}{lastDay && ` · ${longDate(data.start)}–${longDate(lastDay)}`}</h3>
    <p>Planned values come from the first plan saved for each week. Recorded values use cycling rides on the dates they took place.</p>
    <p>Interval time in target comes from each key ride's interval analysis, saved when its ride page is opened. Easy rides use the same effort rule as weekly intensity. Each ride counts in the week it was ridden; rides not linked to a planned workout are left out of both.</p>
    <div className="block-review-weeks">
     {data.weeks.map(week => <WeekReview key={week.start} week={week} maxSeconds={maxSeconds} maxLoad={maxLoad} athleteId={athleteId}/>)}
    </div>
   </>}
  </>}
 </details>;
}

function Comparison({label, planned, actual, maximum, format}: {
 label: string; planned: number | null; actual: number | null; maximum: number; format: (value: number) => string;
}) {
 const values = [{name: 'Planned', value: planned}, {name: 'Recorded', value: actual}];
 return <div className="block-review-metric">
  <h5>{label}</h5>
  <dl>
   {values.map(({name, value}) => <div key={name}>
    <dt>{name}</dt>
    <dd>{value === null ? '—' : format(value)}</dd>
    {value !== null && <span aria-hidden="true" className={`block-review-bar ${name.toLowerCase()}`}>
     <span style={{width: `${100 * value / maximum}%`}}/>
    </span>}
   </div>)}
  </dl>
 </div>;
}

function WeekReview({week, maxSeconds, maxLoad, athleteId}: {
 week: BlockReviewWeek; maxSeconds: number; maxLoad: number; athleteId?: number;
}) {
 const calendar = athleteId === undefined ? '/calendar' : `/coaching/${athleteId}`;
 const ridePath = (id: number) => athleteId === undefined ? `/activities/${id}` : `/coaching/${athleteId}/rides/${id}`;
 const rideState = {from: athleteId === undefined ? '/plan' : calendar};
 const sessions = [...week.sessions.filter(item => item.key), ...week.sessions.filter(item => !item.key)];
 return <article className="block-review-week">
  <header>
   <h4>{weekRange(week.start, week.end)}</h4>
   <p>{week.planned === null ? 'No saved baseline' :
    `Plan saved ${new Date(week.planned.saved_at).toLocaleDateString(undefined, {month: 'short', day: 'numeric'})}`}</p>
  </header>
  <div className="block-review-totals">
   <Comparison label="Cycling time" planned={week.planned?.seconds ?? null} actual={week.actual.seconds}
    maximum={maxSeconds} format={duration}/>
   <Comparison label="Cycling load" planned={week.planned?.load ?? null} actual={week.actual.load}
    maximum={maxLoad} format={value => value.toLocaleString()}/>
  </div>
  <Execution execution={week.execution}/>
  {week.actual.rides_with_load < week.actual.rides &&
   <p>Load available for {week.actual.rides_with_load} of {week.actual.rides} recorded rides.</p>}
  {!!(sessions.length || week.extra_rides.length) && <details className="block-review-sessions">
   <summary>Sessions{sessions.some(item => item.key) && ` · ${sessions.filter(item => item.key && item.status === 'completed').length} of ${sessions.filter(item => item.key).length} key rides recorded`}</summary>
   <ul>
    {sessions.map(item => <li key={item.id}>
     <div>
      <strong>{item.title}</strong>
      <span>{shortDate(item.date)} · {duration(item.seconds)} planned{item.key && ' · Key session'}</span>
     </div>
     <span className="block-session-status">{item.moved && 'Moved · '}{SESSION_STATUS[item.status]}</span>
     {executionNote(item) && <span className="block-session-execution">{executionNote(item)}</span>}
     <div className="block-session-links">
      {item.workout_id !== null && item.scheduled_date &&
       <Link to={`${calendar}?date=${item.scheduled_date}#calendar-workout-${item.workout_id}`}
        aria-label={`Show ${item.title} on calendar`}>Calendar · {shortDate(item.scheduled_date)}</Link>}
      {item.ride && <Link to={ridePath(item.ride.id)} state={rideState}>Ride · {shortDate(item.ride.date)} · {duration(item.ride.seconds)}</Link>}
     </div>
    </li>)}
    {week.extra_rides.map(({ride, status, ...executed}) => <li key={`ride-${ride.id}`}>
     <div><strong>{ride.title}</strong><span>{shortDate(ride.date)} · {duration(ride.seconds)}</span></div>
     <span className="block-session-status">{EXTRA_STATUS[status]}</span>
     {executionNote(executed) && <span className="block-session-execution">{executionNote(executed)}</span>}
     <div className="block-session-links"><Link to={ridePath(ride.id)} state={rideState}>Open ride</Link></div>
    </li>)}
   </ul>
  </details>}
 </article>;
}

function Execution({execution}: {execution: BlockReviewWeek['execution']}) {
 const {key_rides, key_rides_with_intervals, key_rides_without_target_time, below_seconds, within_seconds, above_seconds,
  easy_rides, easy_harder, easy_unknown, unlinked_rides} = execution;
 if (!key_rides && !easy_rides && !unlinked_rides) return null;
 const targeted = below_seconds + within_seconds + above_seconds;
 const missing = key_rides - key_rides_with_intervals - key_rides_without_target_time;
 return <section className="block-review-execution" aria-label="How the week was ridden">
  <h5>How it was ridden</h5>
  {!!key_rides && <div>
   {targeted > 0
    ? <p><strong>{percent(within_seconds, targeted)}</strong> of interval time in target on key sessions</p>
    : <p>No interval time in target to show for key sessions.</p>}
   {targeted > 0 && <TargetTime time={{status: 'recorded', below_seconds, within_seconds, above_seconds}}/>}
   {missing > 0 && <p className="block-review-note">
    Not analysed yet for {missing} of {plural(key_rides, 'key ride')}. Open a ride to analyse it.
   </p>}
   {key_rides_without_target_time > 0 && <p className="block-review-note">
    {key_rides_without_target_time} of {plural(key_rides, 'key ride')} had no usable heart rate or power time against a target.
   </p>}
  </div>}
  {!!easy_rides && <p>
   {easy_harder ? <strong>{easy_harder} of {plural(easy_rides, 'easy ride')} ridden harder than planned</strong>
    : `No easy rides ridden harder than planned (${plural(easy_rides, 'easy ride')})`}
   {!!easy_unknown && ` · ${easy_unknown} without heart rate, power or effort to judge`}
  </p>}
  {!!unlinked_rides && <p className="block-review-note">
   {plural(unlinked_rides, 'ride')} not linked to a planned workout {unlinked_rides === 1 ? 'is' : 'are'} left out.
  </p>}
 </section>;
}
