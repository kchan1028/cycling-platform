import React from 'react';
import {Link} from 'react-router-dom';
import {ArrowRight, BookOpen, Check, Clock, Sparkles} from 'lucide-react';
import type {Athlete, Dashboard, DashboardWarning} from '../types/types';
import type {GuideProgress} from '../hooks/useGuideProgress';
import {LIBRARY, type SetupGuide} from './learn/guideContent';
import {POWER_ZONES} from '../public/training-data';
import {pageMeta} from '../public/site';
import {displayWeight} from '../utils/weight';
import {dateKey} from '../utils/calendarDates';
import DashboardProblem from '../components/DashboardProblem';
import './learn.css';

export const guideMinutes = (guide: SetupGuide) => {
 const words = [guide.why, ...guide.steps, guide.tip ?? ''].join(' ').split(/\s+/).length;
 return Math.max(1, Math.round(words / 200));
};

const shortTitle = (path: string) => pageMeta(path).crumbs.at(-1)?.label ?? pageMeta(path).title;

// Up to three unread library guides chosen from the rider's own situation,
// each with the reason it was picked.
function picksFor(athlete: Athlete, state: Dashboard['state'], read: ReadonlySet<string>) {
 const picks: {path: string; reason: string}[] = [];
 const goal = athlete.primary_goal?.toLowerCase() ?? '';
 if (!athlete.performance_data_confirmed) picks.push({path: '/guides/ftp-test/', reason: 'Your FTP isn’t confirmed yet. A test gives every zone a solid base.'});
 if (state.form <= -15) picks.push({path: '/guides/recovery-in-training-plans/', reason: `Your form is ${Math.round(state.form)}: fatigue is running ahead of fitness.`});
 if (athlete.a_race_date && athlete.a_race_date >= dateKey(new Date())) picks.push({path: '/guides/season-periodization/', reason: 'You have a goal race on the calendar. Build towards it in blocks.'});
 if (/crit|race|road/.test(goal)) picks.push({path: '/guides/road-race-vs-criterium/', reason: `Your goal is ${athlete.primary_goal}. Know what each race asks of you.`});
 if (/climb|gran|fondo|mountain|hill/.test(goal)) picks.push({path: '/guides/pacing-a-climb/', reason: `Your goal is ${athlete.primary_goal}. Pacing decides long climbs.`});
 picks.push(
  {path: '/guides/ftp-and-power-zones/', reason: 'The zones behind every workout in your plan.'},
  {path: '/guides/training-load-fitness-fatigue/', reason: 'What the fitness and form numbers on Today mean.'},
  {path: '/guides/sweet-spot-training/', reason: 'Hard enough to build fitness, easy enough to repeat.'},
 );
 const seen = new Set<string>();
 return picks.filter(pick => !read.has(pick.path) && !seen.has(pick.path) && seen.add(pick.path)).slice(0, 3);
}

function zoneWatts(ftp: number, zone: typeof POWER_ZONES[number], last: boolean) {
 // Each zone starts at the first whole watt at or above its boundary.
 const low = Math.ceil(ftp * zone.low / 100), high = Math.ceil(ftp * zone.high / 100);
 if (zone.low === 0) return `under ${high} W`;
 if (last) return `${low} W and up`;
 return `${low}–${high - 1} W`;
}

function ProgressRing({done, total}: {done: number; total: number}) {
 const radius = 34, circumference = 2 * Math.PI * radius;
 return (
  <svg className="learn-ring" viewBox="0 0 80 80" width="88" height="88" aria-hidden="true">
   <circle cx="40" cy="40" r={radius} className="learn-ring-track"/>
   <circle cx="40" cy="40" r={radius} className="learn-ring-fill"
    strokeDasharray={circumference} strokeDashoffset={circumference * (1 - done / total)}/>
   <text x="40" y="45" textAnchor="middle">{done}/{total}</text>
  </svg>
 );
}

export default function Learn({athlete, state, progress, loadFailed, warning, onRetry}: {
 athlete: Athlete; state: Dashboard['state']; progress: GuideProgress; loadFailed: boolean; warning: DashboardWarning; onRetry: () => void;
}) {
 const {loaded, steps, remaining, setupCheckFailed, read, markRead} = progress;
 const done = steps.length - remaining;
 const upNext = steps.find(step => !step.done)?.guide;
 const ftp = athlete.ftp > 0 ? athlete.ftp : null;
 const weightUnit = athlete.weight_unit ?? 'kg';
 const picks = picksFor(athlete, state, read);

 return (
  <div className="learn">
   <header>
    <div>
     <div className="kicker">Guides</div>
     <h1>Get more from every ride</h1>
     <p>Short walkthroughs of the app, your own numbers explained, and deeper reading when you want it.</p>
    </div>
   </header>

   {loaded && <DashboardProblem warning={warning} stale="Your account couldn’t be refreshed, so your progress and numbers here may be out of date." onRetry={onRetry}/>}
   {!loaded && (
    <section className="learn-hero learn-pending" aria-live="polite">
     {loadFailed ? <>
      <p>We couldn’t load your account, so your setup progress and numbers aren’t shown. The library below still works, but guides you open now won’t be marked as read.</p>
      <button type="button" className="learn-button" onClick={onRetry}>Try again</button>
     </> : <p>Loading your progress…</p>}
    </section>
   )}

   {loaded && <>
   <section className="learn-hero" aria-labelledby="learn-setup-heading">
    <ProgressRing done={done} total={steps.length}/>
    <div className="learn-hero-text">
     <h2 id="learn-setup-heading">{remaining === 0 ? 'You’re fully set up' : `${remaining} ${remaining === 1 ? 'step' : 'steps'} to a fully set-up app`}</h2>
     <p>{remaining === 0
      ? 'Every part of the app has what it needs. The library below goes deeper whenever you want it.'
      : `${done} of ${steps.length} done. Steps tick off by themselves as you use the app.`}</p>
    </div>
    {upNext && (
     <div className="learn-upnext">
      <span className="learn-label"><Sparkles size={14} aria-hidden="true"/> Up next</span>
      <strong>{upNext.title}</strong>
      <span className="learn-muted">{upNext.payoff}</span>
      <Link className="learn-button" to={`/learn/${upNext.slug}`}>Show me how <ArrowRight size={16} aria-hidden="true"/></Link>
     </div>
    )}
   </section>

   <section aria-labelledby="learn-start-heading">
    <h2 className="learn-section-title" id="learn-start-heading">Start here</h2>
    <ol className="learn-steps">
     {steps.map(({guide, done: stepDone, note}, index) => (
      <li key={guide.slug}>
       <Link to={`/learn/${guide.slug}`} className={`learn-step${stepDone ? ' is-done' : ''}`}>
        <span className="learn-step-number" aria-hidden="true">{stepDone ? <Check size={16}/> : index + 1}</span>
        <span className="learn-step-body">
         <strong>{guide.title}</strong>
         <span className="learn-muted">{guide.payoff}</span>
         {note && <span className="learn-step-note">{note}</span>}
         <span className="learn-meta">
          {stepDone
           ? <span className="learn-chip is-done"><Check size={12} aria-hidden="true"/> {guide.doneLabel}</span>
           : <span className="learn-chip">To do</span>}
          <span><Clock size={12} aria-hidden="true"/> {guideMinutes(guide)} min</span>
         </span>
        </span>
       </Link>
      </li>
     ))}
    </ol>
    {setupCheckFailed && <p role="status" className="learn-muted">We couldn’t check your goal, notifications and power profile just now, so those steps may not show as done yet.</p>}
   </section>

   {ftp && (
    <section className="learn-numbers" aria-labelledby="learn-numbers-heading">
     <h2 className="learn-section-title" id="learn-numbers-heading">
      Your sweet spot is <span className="num">{Math.ceil(ftp * .88)}–{Math.floor(ftp * .94)} W</span>
     </h2>
     <p className="learn-muted">
      Worked out from the FTP in your profile, <span className="num">{ftp} W</span>
      {athlete.weight_kg ? <>, which is <strong className="num">{(ftp / athlete.weight_kg).toFixed(1)} W/kg</strong> at {displayWeight(athlete.weight_kg, weightUnit)} {weightUnit}</> : null}.
      {!athlete.performance_data_confirmed && <> <Link to="/profile">Confirm your FTP</Link> to make sure these are right.</>}
     </p>
     <ul className="learn-zones">
      {POWER_ZONES.map((zone, index) => (
       <li key={zone.zone}>
        <span className="learn-zone-swatch" style={{background: zone.color}} aria-hidden="true"/>
        <span className="learn-zone-name"><strong>{zone.zone}</strong> {zone.name}</span>
        <span className="num learn-zone-watts">{zoneWatts(ftp, zone, index === POWER_ZONES.length - 1)}</span>
        <span className="learn-zone-use">{zone.use}</span>
       </li>
      ))}
     </ul>
     <a className="learn-text-link" href="/guides/ftp-and-power-zones/" onClick={() => markRead('/guides/ftp-and-power-zones/')}>
      How zones come from FTP <ArrowRight size={14} aria-hidden="true"/>
     </a>
    </section>
   )}

   {picks.length > 0 && (
    <section aria-labelledby="learn-picks-heading">
     <h2 className="learn-section-title" id="learn-picks-heading">Picked for you</h2>
     <div className="learn-picks">
      {picks.map(pick => (
       <a key={pick.path} href={pick.path} className="learn-pick" onClick={() => markRead(pick.path)}>
        <BookOpen size={18} aria-hidden="true"/>
        <strong>{shortTitle(pick.path)}</strong>
        <span className="learn-muted">{pick.reason}</span>
       </a>
      ))}
     </div>
    </section>
   )}

   </>}

   <section aria-labelledby="learn-library-heading">
    <h2 className="learn-section-title" id="learn-library-heading">Library</h2>
    <div className="learn-tracks">
     {LIBRARY.map(track => {
      const readCount = track.guides.filter(([path]) => read.has(path)).length;
      return (
       <article key={track.id} className="learn-track">
        <div className="learn-track-head">
         <h3>{track.title}</h3>
         <span className="learn-muted num">{readCount} of {track.guides.length} read</span>
        </div>
        <p className="learn-muted">{track.blurb}</p>
        <div className="learn-track-bar" aria-hidden="true"><span style={{width: `${readCount / track.guides.length * 100}%`}}/></div>
        <ul>
         {track.guides.map(([path, minutes]) => (
          <li key={path}>
           <a href={path} onClick={() => markRead(path)}>
            <span className={`learn-read-dot${read.has(path) ? ' is-read' : ''}`} aria-hidden="true">{read.has(path) && <Check size={11}/>}</span>
            <span className="learn-track-title">{shortTitle(path)}{read.has(path) && <span className="sr-only"> (read)</span>}</span>
            <span className="learn-muted num">{minutes} min</span>
           </a>
          </li>
         ))}
        </ul>
       </article>
      );
     })}
    </div>
   </section>
  </div>
 );
}
