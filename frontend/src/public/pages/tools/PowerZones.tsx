import React, {useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import {AdSlot, NextSteps, PageHead, PublicLayout, WorkoutFigure, ZoneScale} from '../../components';
import {track} from '../../analytics';
import {pageMeta} from '../../site';
import {EXAMPLES, POWER_ZONES} from '../../training-data';
import {FTP_TESTS, ftpFrom} from '../../ftpTest';

const meta = pageMeta('/tools/power-zones/');

export default function PowerZones() {
 const [mode, setMode] = useState<'ftp' | 'test'>('ftp');
 const [testKey, setTestKey] = useState<typeof FTP_TESTS[number]['key']>('twenty');
 const [testText, setTestText] = useState('');
 const [ftpText, setFtpText] = useState('');
 const [weightText, setWeightText] = useState('');
 const started = useRef(false);
 const completed = useRef(false);

 const test = FTP_TESTS.find(t => t.key === testKey)!;
 const testPower = Number(testText);
 const testValid = testText.trim() !== '' && Number.isFinite(testPower) && testPower >= 60 && testPower <= 1500;
 const ftp = mode === 'test' ? (testValid ? ftpFrom(testPower, test.factor) : NaN) : Number(ftpText);
 const weight = Number(weightText);
 const valid = Number.isFinite(ftp) && ftp >= 50 && ftp <= 700;
 const wkg = valid && weight >= 30 && weight <= 200 ? ftp / weight : null;

 const note = (n: number) => {
  if (!started.current) { started.current = true; track('calculator_started', {tool: 'power_zones'}); }
  if (!completed.current && n >= 50 && n <= 700) { completed.current = true; track('calculator_completed', {tool: 'power_zones'}); }
 };
 const onFtp = (value: string) => { setFtpText(value); note(Number(value)); };
 const onTest = (value: string) => { setTestText(value); const n = Number(value); note(n >= 60 && n <= 1500 ? ftpFrom(n, test.factor) : NaN); };

 return (
  <PublicLayout meta={meta}>
   <PageHead meta={meta} lede="Enter your FTP, or the result of a 20-minute, ramp or 8-minute test, to see your six power zones in watts. Free, with no signup or subscription; the zones match the ones SurgeIQ Lab uses in the app."/>
   <div className="wrap tool">
    <form onSubmit={e => e.preventDefault()} aria-label="Power zone calculator">
     <div className="chips" role="group" aria-label="Start from">
      <button type="button" className="chip" aria-pressed={mode === 'ftp'} onClick={() => setMode('ftp')}>I know my FTP</button>
      <button type="button" className="chip" aria-pressed={mode === 'test'} onClick={() => setMode('test')}>From a test result</button>
     </div>
     {mode === 'ftp' ? (
      <div className="field">
       <label htmlFor="ftp">Your FTP (watts)</label>
       <input id="ftp" inputMode="numeric" type="number" min={50} max={700} placeholder="e.g. 250" value={ftpText} onChange={e => onFtp(e.target.value)}/>
       <small>Not sure? See <Link to="/guides/ftp-test/">how to test your FTP</Link>.</small>
      </div>
     ) : (
      <>
       <div className="chips" role="group" aria-label="Which test?">
        {FTP_TESTS.map(t => <button key={t.key} type="button" className="chip" aria-pressed={testKey === t.key} onClick={() => setTestKey(t.key)}>{t.name}</button>)}
       </div>
       <div className="field">
        <label htmlFor="test">Your {test.basis} (watts)</label>
        <input id="test" inputMode="numeric" type="number" min={60} max={1500} placeholder={`e.g. ${test.tested}`} value={testText} onChange={e => onTest(e.target.value)}/>
        <small>FTP is {Math.round(test.factor * 100)}% of this. <Link to="/guides/ftp-test/">How each test works</Link>.</small>
       </div>
      </>
     )}
     <div className="field">
      <label htmlFor="weight">Body weight (kg, optional)</label>
      <input id="weight" inputMode="decimal" type="number" min={30} max={200} placeholder="e.g. 72" value={weightText} onChange={e => setWeightText(e.target.value)}/>
      <small>Only used to show watts per kilogram. Nothing you enter is sent or stored.</small>
     </div>
     {mode === 'ftp' && ftpText && !valid && <p role="alert" style={{color: '#ffb84d'}}>Enter an FTP between 50 and 700 W.</p>}
     {mode === 'test' && testText && !valid && <p role="alert" style={{color: '#ffb84d'}}>Enter a test power that gives an FTP between 50 and 700 W.</p>}
    </form>

    <div className="result" aria-live="polite">
     {valid ? (
      <>
       <div className="stat-row">
        <div><span>FTP</span><strong>{ftp} W</strong>{mode === 'test' && <small className="muted num">{testPower} W × {test.factor.toFixed(2)}</small>}</div>
        {wkg && <div><span>Watts per kg</span><strong>{wkg.toFixed(2)}</strong></div>}
       </div>
       <ZoneScale ftp={ftp}/>
       <div className="table-scroll">
        <table>
         <thead><tr><th>Zone</th><th>Watts</th><th>% FTP</th></tr></thead>
         <tbody>
          {POWER_ZONES.map(z => (
           <tr key={z.zone}>
            <td><span style={{display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: z.color, marginRight: 8}}/> <strong>{z.zone}</strong> {z.name}</td>
            <td className="num">{z.low === 0 ? `< ${Math.round(ftp * z.high / 100)}` : `${Math.round(ftp * z.low / 100)}–${Math.round(ftp * z.high / 100)}`} W</td>
            <td className="num">{z.low === 0 ? `< ${z.high}%` : `${z.low}–${z.high}%`}</td>
           </tr>
          ))}
         </tbody>
        </table>
       </div>
      </>
     ) : (
      <>
       <p className="muted" style={{marginTop: 0}}>Your zones appear here. The scale below shows the zone boundaries as a percentage of FTP.</p>
       <ZoneScale/>
      </>
     )}
    </div>
   </div>

   <div className="wrap">
    <div className="prose">
     <h2 id="interpret">How to use the result</h2>
     <p>
      Each zone is a band of effort with a typical training purpose. Structured workouts usually give targets as a percentage of FTP;
      this table turns them into the watts you will see on your power meter.
     </p>
     <div className="table-scroll">
      <table>
       <thead><tr><th>Zone</th><th>Typical use</th></tr></thead>
       <tbody>{POWER_ZONES.map(z => <tr key={z.zone}><td><strong>{z.zone} {z.name}</strong></td><td>{z.use}</td></tr>)}</tbody>
      </table>
     </div>

     <h2 id="example">Example</h2>
     <p>
      With an FTP of {valid ? ftp : 250} W, the work intervals of “4 × 5 min at 105–110% FTP” are{' '}
      <strong className="num">{Math.round((valid ? ftp : 250) * 1.05)}–{Math.round((valid ? ftp : 250) * 1.10)} W</strong> — the bottom of Z5 — and the 3 min recoveries at
      50–60% are <strong className="num">{Math.round((valid ? ftp : 250) * 0.5)}–{Math.round((valid ? ftp : 250) * 0.6)} W</strong>.
     </p>
     <WorkoutFigure structure={EXAMPLES.classic.structure} ftp={valid ? ftp : 250}
      caption={`VO2max 4 × 5 with targets shown for an FTP of ${valid ? ftp : 250} W.`}/>

     <h2 id="limits">Limitations</h2>
     <ul>
      <li>Zones are only as good as the FTP estimate; a 5% error shifts every boundary by 5%.</li>
      <li>Boundaries are conventions — neighbouring values either side of a boundary are not different efforts.</li>
      <li>Very short efforts depend on more than FTP, so Z6 targets are a rough guide.</li>
      <li>Heat, fatigue and altitude change how a given wattage feels.</li>
     </ul>

     <h2 id="method">Methodology</h2>
     <p>
      Boundaries are 55, 75, 90, 105, 120 and 150% of FTP, following Allen and Coggan’s power levels (<em>Training and Racing with a
      Power Meter</em>) as implemented in SurgeIQ Lab. The app shows six zones and does not display a separate neuromuscular level.
      Watts are rounded to the nearest whole number. From a test result, FTP is 95% of 20-minute average power, 75% of the best minute of a
      ramp test, or 90% of the higher 8-minute effort, as explained in <Link to="/guides/ftp-test/">how to test your FTP</Link>.
     </p>

     <NextSteps items={[
      {to: '/tools/workout-builder/', label: 'Build a workout with these zones', why: 'Set %FTP targets and download a FIT file.'},
      {to: '/guides/ftp-and-power-zones/', label: 'FTP and power zones', why: 'How FTP is estimated and zones are derived.'},
      {to: '/tools/climb-calculator/', label: 'Climb calculator', why: 'What your W/kg means on a real climb.'},
      {to: '/guides/endurance-threshold-vo2/', label: 'Workout types', why: 'Which zones each kind of session uses.'},
     ]}/>
    </div>
   </div>
   <AdSlot slot="tool"/>
  </PublicLayout>
 );
}
