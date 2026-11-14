import React, {useEffect, useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import {AdSlot, NextSteps, PageHead, PublicLayout} from '../../components';
import {track} from '../../analytics';
import {pageMeta} from '../../site';
import {FIVE_ZONE_NAMES, FRIEL_BIKE, FRIEL_NAMES, GARMIN_MAX, friel, garmin, reserve} from '../../hrZones';

const meta = pageMeta('/tools/heart-rate-zones/');

type Method = 'lthr' | 'max' | 'reserve';
const METHODS: {key: Method; label: string}[] = [
 {key: 'lthr', label: 'Threshold heart rate (LTHR)'},
 {key: 'max', label: 'Maximum heart rate'},
 {key: 'reserve', label: 'Heart rate reserve'},
];
const num = (text: string) => (text.trim() === '' ? NaN : Number(text));
const inRange = (n: number, low: number, high: number) => Number.isFinite(n) && n >= low && n <= high;
const bpm = (low: number | null, high: number | null) =>
 low === null ? `< ${high}` : high === null ? `> ${low}` : `${low}–${high}`;

interface Row {zone: string; name: string; bpm: string; basis: string}

function rows(method: Method, lthr: number, maxHr: number, restHr: number): Row[] {
 if (method === 'lthr') {
  return friel(lthr).map((z, i) => {
   const p = FRIEL_BIKE[i];
   return {zone: z.zone, name: FRIEL_NAMES[z.zone], bpm: bpm(z.low, z.high), basis: p.low === 0 ? `< ${p.high}%` : p.high === null ? `> ${p.low}%` : `${p.low}–${p.high}%`};
  });
 }
 const zones = method === 'max' ? garmin(maxHr) : reserve(maxHr, restHr);
 return zones.map((z, i) => ({zone: z.zone, name: FIVE_ZONE_NAMES[i], bpm: bpm(z.low, z.high), basis: `${GARMIN_MAX[i].low}–${GARMIN_MAX[i].high}%`}));
}

export default function HeartRateZoneCalculator() {
 const [method, setMethod] = useState<Method>('lthr');
 const [lthrText, setLthrText] = useState('');
 const [maxText, setMaxText] = useState('');
 const [restText, setRestText] = useState('');
 const started = useRef(false);
 const completed = useRef(false);

 const touched = (set: (value: string) => void) => (event: React.ChangeEvent<HTMLInputElement>) => {
  set(event.target.value);
  if (!started.current) { started.current = true; track('calculator_started', {tool: 'heart_rate_zones'}); }
 };

 const lthr = num(lthrText), maxHr = num(maxText), restHr = num(restText);
 const errors = method === 'lthr'
  ? [lthrText && !inRange(lthr, 100, 210) && 'Enter a threshold heart rate between 100 and 210 bpm.']
  : [
   maxText && !inRange(maxHr, 120, 230) && 'Enter a maximum heart rate between 120 and 230 bpm.',
   method === 'reserve' && restText && !inRange(restHr, 30, 100) && 'Enter a resting heart rate between 30 and 100 bpm.',
   method === 'reserve' && inRange(maxHr, 120, 230) && inRange(restHr, 30, 100) && restHr >= maxHr - 40 && 'Resting heart rate must be well below maximum.',
  ];
 const shown = errors.filter(Boolean) as string[];
 const ready = shown.length === 0 && (method === 'lthr' ? inRange(lthr, 100, 210)
  : method === 'max' ? inRange(maxHr, 120, 230)
  : inRange(maxHr, 120, 230) && inRange(restHr, 30, 100));
 const result = ready ? rows(method, lthr, maxHr, restHr) : null;
 const basisLabel = method === 'lthr' ? '% of LTHR' : method === 'max' ? '% of max' : '% of reserve';

 useEffect(() => {
  if (ready && !completed.current) { completed.current = true; track('calculator_completed', {tool: 'heart_rate_zones'}); }
 }, [ready]);

 return (
  <PublicLayout meta={meta}>
   <PageHead meta={meta} lede="Enter your threshold or maximum heart rate to see your cycling heart rate zones in beats per minute. Free, with no signup, and nothing you enter leaves your browser."/>
   <div className="wrap tool">
    <form onSubmit={e => e.preventDefault()} aria-label="Heart rate zone calculator">
     <div className="chips" role="group" aria-label="Which number do you know?">
      {METHODS.map(m => (
       <button key={m.key} type="button" className="chip" aria-pressed={method === m.key} onClick={() => setMethod(m.key)}>{m.label}</button>
      ))}
     </div>
     {method === 'lthr' ? (
      <div className="field">
       <label htmlFor="lthr">Lactate threshold heart rate (bpm)</label>
       <input id="lthr" inputMode="numeric" type="number" min={100} max={210} placeholder="e.g. 168" value={lthrText} onChange={touched(setLthrText)}/>
       <small>From a 30-minute solo time trial: your average heart rate over the last 20 minutes. <Link to="/guides/heart-rate-zones/">How to test</Link>.</small>
      </div>
     ) : (
      <div className="field-row">
       <div className="field">
        <label htmlFor="max">Maximum heart rate (bpm)</label>
        <input id="max" inputMode="numeric" type="number" min={120} max={230} placeholder="e.g. 185" value={maxText} onChange={touched(setMaxText)}/>
        <small>A measured maximum, not 220 minus age.</small>
       </div>
       {method === 'reserve' && (
        <div className="field">
         <label htmlFor="rest">Resting heart rate (bpm)</label>
         <input id="rest" inputMode="numeric" type="number" min={30} max={100} placeholder="e.g. 50" value={restText} onChange={touched(setRestText)}/>
         <small>Lying down, just after waking.</small>
        </div>
       )}
      </div>
     )}
     {shown.map(e => <p key={e} role="alert" style={{color: '#ffb84d', margin: 0}}>{e}</p>)}
     <small className="muted">Nothing you enter is sent or stored.</small>
    </form>

    <div className="result" aria-live="polite">
     {result ? (
      <div className="table-scroll">
       <table>
        <thead><tr><th>Zone</th><th>bpm</th><th>{basisLabel}</th></tr></thead>
        <tbody>
         {result.map(r => (
          <tr key={r.zone}><td><strong>{r.zone}</strong> {r.name}</td><td className="num">{r.bpm}</td><td className="num">{r.basis}</td></tr>
         ))}
        </tbody>
       </table>
      </div>
     ) : (
      <p className="muted" style={{marginTop: 0}}>
       Your zones appear here. If you know your threshold heart rate, use it: it comes from a sustained effort, so the zones line up best with
       how training feels.
      </p>
     )}
    </div>
   </div>

   <div className="wrap">
    <div className="prose">
     <h2 id="which">Which method to use</h2>
     <p>
      The three methods give the same rider noticeably different zones, so pick one and stay with it. Threshold heart rate (LTHR) is the most
      useful for cycling: it comes from a hard 30-minute effort and anchors the zones to what you can actually sustain. Maximum heart rate works
      if the number is a real measured maximum; an age formula such as 220 minus age can be far off for any one person. Heart rate reserve (the
      Karvonen method) adds your resting heart rate, which spreads the zones to fit your own range.
     </p>
     <p>
      The <Link to="/guides/heart-rate-zones/">heart rate zones guide</Link> compares the systems side by side for one rider and explains how to
      test for each number.
     </p>

     <h2 id="use">Using heart rate zones</h2>
     <ul>
      <li>Heart rate lags behind effort. In a 30-second sprint or the first minutes of an interval it hasn’t caught up yet, so pace short efforts by feel or power.</li>
      <li>It drifts upward over long rides, in heat and when you’re dehydrated, even at the same power. On a long endurance ride, expect to ease off slightly to stay in zone.</li>
      <li>Sleep, illness, caffeine and some medicines (beta blockers in particular) change heart rate. Check with your doctor if you take medication that affects it.</li>
     </ul>
     <p>
      Structured workouts can use heart rate targets directly: the <Link to="/tools/workout-builder/">workout builder</Link> accepts bpm and
      zone targets and writes them into the FIT file, so a Garmin Edge alerts you when you drift out of range.
     </p>

     <h2 id="method">Methodology</h2>
     <p>
      LTHR zones are Joe Friel’s seven cycling zones as a percentage of lactate threshold heart rate. Maximum heart rate zones are five bands at
      50–60, 60–70, 70–80, 80–90 and 90–100% of maximum, the table Garmin’s Edge manuals use. Heart rate reserve zones apply the same five bands
      to the reserve (maximum minus resting) and add resting heart rate back, following Karvonen (1957). Values are rounded to the nearest beat, so
      neighbouring zones can share a boundary value, and Friel’s table leaves small gaps between some zones (a beat or two that belongs to
      neither). These are general training zones, not medical advice.
     </p>

     <NextSteps items={[
      {to: '/guides/heart-rate-zones/', label: 'Heart rate zones guide', why: 'How to test and why the systems differ.'},
      {to: '/tools/workout-builder/', label: 'Workout builder', why: 'Write a workout with heart rate targets.', event: 'guide_to_tool'},
      {to: '/tools/power-zones/', label: 'Power zone calculator', why: 'Have a power meter? Zones from your FTP.'},
     ]}/>
    </div>
   </div>
   <AdSlot slot="tool"/>
  </PublicLayout>
 );
}
