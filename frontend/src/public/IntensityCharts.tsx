import React from 'react';
import WorkoutStepChart from '../components/workout/WorkoutStepChart';
import {Day, MODELS, POLARIZED_WEEK, PYRAMIDAL_WEEK, minutesByZone, weekMinutes} from './intensityDistribution';

const ZONE_COLORS = ['#8ecbff', '#9cff78', '#ff9f5a'];
const ZONE_NAMES = ['Easy', 'Moderate', 'Hard'];
const hours = (min: number) => `${Math.round(min / 6) / 10} h`;

function WeekRow({title, days}: {title: string; days: Day[]}) {
 const m = minutesByZone(days);
 return (
  <div>
   <div style={{display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: '.88rem', marginBottom: 6}}>
    <strong>{title}</strong>
    <span className="muted num">{hours(weekMinutes(days))} · {m.hard} min hard · {m.moderate} min moderate</span>
   </div>
   <div style={{display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4}}>
    {days.map(d => (
     <div key={d.day} title={d.name} style={{background: '#171e2c', border: '1px solid #202837', borderRadius: 8, padding: 4, minWidth: 0}}>
      <div className="muted" style={{fontSize: '.7rem', textAlign: 'center'}}>{d.day}</div>
      <div style={{height: 44}}>{d.structure ? <WorkoutStepChart structure={d.structure} compact/> : null}</div>
      <div style={{fontSize: '.66rem', lineHeight: 1.2, textAlign: 'center', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis'}}>{d.short}</div>
     </div>
    ))}
   </div>
  </div>
 );
}

export function ExampleWeeks() {
 const pol = minutesByZone(POLARIZED_WEEK), pyr = minutesByZone(PYRAMIDAL_WEEK);
 return (
  <figure>
   <div role="img" aria-label={`Two example weeks, each with four easy rides and two harder days. The polarized week has ${pol.hard} minutes of work above threshold; the pyramidal week has ${pyr.moderate} minutes between tempo and threshold.`}
    style={{display: 'grid', gap: 16, contain: 'inline-size'}}>
    <WeekRow title="Polarized week" days={POLARIZED_WEEK}/>
    <WeekRow title="Pyramidal week" days={PYRAMIDAL_WEEK}/>
    <p className="small muted" style={{margin: 0}}>Polarized: VO2max 5 × 3 min and 4 × 5 min. Pyramidal: threshold 3 × 10 min and sweet spot 3 × 15 min. Easy: 90-minute endurance rides and a 45-minute recovery spin.</p>
   </div>
   <figcaption>
    Same four easy rides in both weeks. The polarized week does {pol.hard} minutes of work above threshold; the pyramidal week does
    {' '}{pyr.moderate} minutes between tempo and threshold. Minutes count work at each step’s %FTP target, using the site’s example workouts.
   </figcaption>
  </figure>
 );
}

export function ModelBars() {
 return (
  <figure>
   <div role="img" aria-label={MODELS.map(m => `${m.name}: ${m.split.map((v, i) => `${v}% ${ZONE_NAMES[i].toLowerCase()}`).join(', ')}`).join('. ')}
    style={{display: 'grid', gap: 12}}>
    {MODELS.map(m => (
     <div key={m.key}>
      <div style={{fontSize: '.86rem', fontWeight: 700, marginBottom: 4}}>{m.name}</div>
      <div style={{display: 'flex', height: 26, borderRadius: 6, overflow: 'hidden', gap: 2}}>
       {m.split.map((v, i) => (
        <div key={i} style={{flexGrow: v, flexBasis: 0, minWidth: 0, background: ZONE_COLORS[i], color: '#0c1017', fontSize: '.76rem', fontWeight: 800,
         lineHeight: '26px', textAlign: 'center', overflow: 'hidden', whiteSpace: 'nowrap'}}>{v}%</div>
       ))}
      </div>
     </div>
    ))}
    <div aria-hidden="true" style={{display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: '.78rem', color: '#c7cedb'}}>
     {ZONE_NAMES.map((z, i) => <span key={z}><i style={{display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: ZONE_COLORS[i], marginRight: 6}}/>{z} (zone {i + 1})</span>)}
    </div>
   </div>
   <figcaption>
    Typical shapes, counted by what each session is for: polarized and pyramidal both keep about 80% easy; polarized puts the rest mostly above
    threshold, pyramidal mostly between the thresholds. Illustrative, not prescriptions.
   </figcaption>
  </figure>
 );
}
