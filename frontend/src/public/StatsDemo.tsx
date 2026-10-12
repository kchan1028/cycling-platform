import React, {useEffect, useState} from 'react';
import WorkoutStepChart from '../components/workout/WorkoutStepChart';
import {EXAMPLES, POWER_ZONES, estimateLoad} from './training-data';

// A short, looping product demo drawn from the same zone table, workout model
// and load estimate as the free tools, so it can't show numbers they wouldn't.
// Plays only after mount (the pre-rendered page shows the first scene), never
// with reduced motion, and always has a pause control. The progress bar's own
// CSS animation is the timer: pausing the animation pauses the demo.
const FTP = 250, WEIGHT = 72;
const WORKOUT = EXAMPLES.classic;
const ESTIMATE = estimateLoad(WORKOUT.structure)!;
const FILE_NAME = WORKOUT.name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() + '.fit';
const minutes = (seconds: number) => Math.round(seconds / 60);
const zoneWatts = (z: typeof POWER_ZONES[number]) =>
 z.low === 0 ? `< ${Math.round(FTP * z.high / 100)} W` : `${Math.round(FTP * z.low / 100)}–${Math.round(FTP * z.high / 100)} W`;

const SCENES = [
 {label: 'Your FTP', title: 'Start with one number'},
 {label: 'Zones', title: 'See your zones in watts'},
 {label: 'Workout', title: 'Build a structured workout'},
 {label: 'Ride', title: 'Take it to your bike computer'},
];

function Scene({index}: {index: number}) {
 if (index === 0) return (
  <div className="demo-in demo-ftp">
   <div className="demo-field"><span>FTP</span><strong className="num"><span className="demo-type">{FTP}</span> W</strong></div>
   <div className="demo-field"><span>Weight</span><strong className="num">{WEIGHT} kg</strong></div>
   <div className="demo-result demo-in" style={{animationDelay: '.8s'}}>
    <strong>{(FTP / WEIGHT).toFixed(2)}</strong> <span>W/kg</span>
    <p>Your FTP relative to body weight, with six training zones worked out from it.</p>
   </div>
  </div>
 );
 if (index === 1) return (
  <ul className="demo-zones" aria-label={`Power zones for a ${FTP} W FTP`}>
   {POWER_ZONES.map((z, i) => (
    <li key={z.zone}>
     <span className="demo-zone-name"><strong>{z.zone}</strong> {z.name}</span>
     <span className="demo-zone-track"><span className="demo-bar" style={{width: `${z.high / 150 * 100}%`, background: z.color, animationDelay: `${i * .12}s`}}/></span>
     <span className="num demo-zone-watts">{zoneWatts(z)}</span>
    </li>
   ))}
  </ul>
 );
 if (index === 2) return (
  <div className="demo-in">
   <p className="small muted" style={{margin: '0 0 8px'}}>{WORKOUT.name} · {WORKOUT.summary}</p>
   <div className="demo-reveal"><WorkoutStepChart structure={WORKOUT.structure} ftp={FTP}/></div>
   <div className="stat-row demo-in" style={{animationDelay: '1.2s', margin: '14px 0 0'}}>
    <div><span>Duration</span><strong>{minutes(ESTIMATE.seconds)} min</strong></div>
    <div><span>Est. load</span><strong>{ESTIMATE.load}</strong></div>
    <div><span>Time in Z5</span><strong>{minutes(ESTIMATE.byZone.get('Z5') || 0)} min</strong></div>
   </div>
  </div>
 );
 return (
  <div className="demo-in">
   <ol className="flow" aria-label="From workout to bike computer">
    <li>{WORKOUT.name}<small>{minutes(ESTIMATE.seconds)} min · load {ESTIMATE.load}</small></li>
    <li className="demo-in" style={{animationDelay: '.5s'}}>FIT workout file<small>{FILE_NAME}</small></li>
    <li className="demo-in" style={{animationDelay: '1s'}}>Bike computer<small>e.g. Garmin Edge</small></li>
   </ol>
   <p className="demo-free demo-in" style={{animationDelay: '1.6s'}}>No account. No subscription. Free.</p>
  </div>
 );
}

export default function StatsDemo() {
 const [scene, setScene] = useState(0);
 const [playing, setPlaying] = useState(false);

 useEffect(() => {
  if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) setPlaying(true);
 }, []);

 return (
  <section className={`demo${playing ? '' : ' paused'}`} aria-label="Demo: from FTP to a workout on your bike computer">
   <div className="demo-head">
    <div>
     <span className="demo-tag">Demo · {scene + 1}/{SCENES.length}</span>
     <p className="demo-title">{SCENES[scene].title}</p>
    </div>
    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPlaying(p => !p)}>
     {playing ? 'Pause' : 'Play'}
    </button>
   </div>
   <div className="demo-stage" key={scene}><Scene index={scene}/></div>
   <div className="demo-steps">
    {SCENES.map((s, i) => (
     <button key={s.label} type="button" onClick={() => setScene(i)} aria-current={i === scene ? 'step' : undefined} className={i < scene ? 'done' : undefined}>
      <span className="demo-track">
       <span key={i === scene ? `on-${scene}` : 'off'} onAnimationEnd={() => i === scene && setScene((scene + 1) % SCENES.length)}/>
      </span>
      {s.label}
     </button>
    ))}
   </div>
  </section>
 );
}
