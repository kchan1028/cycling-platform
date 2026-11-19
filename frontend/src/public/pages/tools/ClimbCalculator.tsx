import React, {useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import {AdSlot, NextSteps, PageHead, PublicLayout} from '../../components';
import {track} from '../../analytics';
import {CLIMB_DEFAULTS, ClimbInput, climbResult, formatClock, fromPower, fromTime, parseClock} from '../../climb';
import {pageMeta} from '../../site';
import {POWER_ZONES} from '../../training-data';

const meta = pageMeta('/tools/climb-calculator/');

const PRESETS = [
 {label: 'Short and steep · 2 km at 8%', distance: '2', gradient: '8'},
 {label: 'Long and steady · 10 km at 5%', distance: '10', gradient: '5'},
 {label: 'Alpe d’Huez · 13.8 km at 8.1%', distance: '13.8', gradient: '8.1'},
];
// Categorical slots validated for the dark result panel (dataviz validator).
const SPLIT = [
 {key: 'gravity', label: 'Lifting you and the bike', color: '#3987e5'},
 {key: 'rolling', label: 'Rolling resistance', color: '#d95926'},
 {key: 'aero', label: 'Air resistance', color: '#199e70'},
] as const;

const num = (text: string) => (text.trim() === '' ? NaN : Number(text));
const inRange = (n: number, low: number, high: number) => Number.isFinite(n) && n >= low && n <= high;
const pct = (share: number) => share < .01 ? '<1%' : `${Math.round(share * 100)}%`;

function PowerSplit({result}: {result: ReturnType<typeof climbResult>}) {
 const wheel = result.watts * CLIMB_DEFAULTS.efficiency;
 return (
  <div>
   <div role="img" aria-label={SPLIT.map(s => `${s.label} ${pct(result.share[s.key])}`).join(', ')}
    style={{display: 'flex', gap: 2, height: 16, margin: '4px 0 12px'}}>
    {SPLIT.map((s, i) => (
     <span key={s.key} style={{flexGrow: result.share[s.key], flexBasis: 0, minWidth: 3, background: s.color, borderRadius: i === SPLIT.length - 1 ? '0 4px 4px 0' : 0}}/>
    ))}
   </div>
   <ul className="split-legend">
    {SPLIT.map(s => (
     <li key={s.key}><i style={{background: s.color}}/><strong className="num">{pct(result.share[s.key])}</strong> {s.label} <span className="muted num">· {Math.round(wheel * result.share[s.key])} W</span></li>
    ))}
   </ul>
  </div>
 );
}

export default function ClimbCalculator() {
 const [distanceText, setDistanceText] = useState('13.8');
 const [gradientText, setGradientText] = useState('8.1');
 const [riderText, setRiderText] = useState('72');
 const [bikeText, setBikeText] = useState('9');
 const [mode, setMode] = useState<'power' | 'time'>('power');
 const [powerText, setPowerText] = useState('250');
 const [timeText, setTimeText] = useState('60:00');
 const [ftpText, setFtpText] = useState('');
 const [cdaText, setCdaText] = useState(String(CLIMB_DEFAULTS.cda));
 const [crrText, setCrrText] = useState(String(CLIMB_DEFAULTS.crr));
 const started = useRef(false);

 const touched = (set: (value: string) => void) => (event: React.ChangeEvent<HTMLInputElement>) => {
  set(event.target.value);
  if (!started.current) { started.current = true; track('calculator_started', {tool: 'climb'}); }
 };

 const input: ClimbInput = {
  ...CLIMB_DEFAULTS,
  distanceKm: num(distanceText), gradientPct: num(gradientText), riderKg: num(riderText), bikeKg: num(bikeText),
  cda: num(cdaText), crr: num(crrText),
 };
 const power = num(powerText);
 const seconds = parseClock(timeText);
 const ftp = num(ftpText);
 const errors = [
  !inRange(input.distanceKm, .1, 100) && 'Enter a climb length between 0.1 and 100 km.',
  !inRange(input.gradientPct, 0, 25) && 'Enter an average gradient between 0 and 25%.',
  !inRange(input.riderKg, 30, 200) && 'Enter a rider weight between 30 and 200 kg.',
  !inRange(input.bikeKg, 3, 40) && 'Enter a bike and kit weight between 3 and 40 kg.',
  !inRange(input.cda, .15, .8) && 'Enter a drag area (CdA) between 0.15 and 0.8 m².',
  !inRange(input.crr, .001, .03) && 'Enter a rolling resistance (Crr) between 0.001 and 0.03.',
  mode === 'power' && !inRange(power, 30, 2000) && 'Enter a power between 30 and 2,000 W.',
  mode === 'time' && (seconds === null || input.distanceKm * 1000 / seconds > 25) && 'Enter a target time such as 45:00 or 1:05:00.',
 ].filter(Boolean) as string[];
 const result = errors.length ? null : mode === 'power' ? fromPower(input, power) : fromTime(input, seconds!);

 const ftpShare = result && inRange(ftp, 50, 700) ? result.watts / ftp : null;
 const zone = ftpShare === null ? null : POWER_ZONES.find(z => ftpShare * 100 < z.high) || POWER_ZONES[POWER_ZONES.length - 1];
 const minutes = result ? result.seconds / 60 : 0;
 const pacingNote = ftpShare === null ? null
  : ftpShare >= 1 && minutes > 60 ? 'That’s at or above FTP for more than an hour. FTP is roughly the power you can hold for about an hour, so this pace is unlikely to be sustainable: try a lower power or a longer target time.'
  : ftpShare > 1.05 && minutes > 20 ? 'That’s above FTP for more than 20 minutes, which is hard for most riders to sustain. A steady effort near threshold is a safer plan.'
  : null;

 // What would change it: one kilogram, ten watts, one minute.
 const lighter = result && (mode === 'power'
  ? `about ${formatClock(result.seconds - fromPower({...input, riderKg: input.riderKg - 1}, result.watts).seconds)} faster at the same power`
  : `about ${Math.round(result.watts - fromTime({...input, riderKg: input.riderKg - 1}, result.seconds).watts)} W less for the same time`);
 const stronger = result && (mode === 'power'
  ? {label: '10 W more', text: `about ${formatClock(result.seconds - fromPower(input, result.watts + 10).seconds)} faster`}
  : result.seconds > 120 ? {label: 'One minute faster', text: `about ${Math.round(fromTime(input, result.seconds - 60).watts - result.watts)} W more`} : null);

 // The same rider on the flat, for the "why W/kg" explanation.
 const flat = result ? fromPower({...input, gradientPct: 0}, result.watts) : null;
 const example = result ?? fromPower({...CLIMB_DEFAULTS, distanceKm: 13.8, gradientPct: 8.1, riderKg: 72, bikeKg: 9}, 250);

 return (
  <PublicLayout meta={meta}>
   <PageHead meta={meta} lede="Estimate how long a climb will take at the power you can hold, or the power you need for a target time — free, with no signup or subscription. See your speed, VAM and W/kg, and where your watts go on the way up."/>
   <div className="wrap tool">
    <form onSubmit={e => e.preventDefault()} aria-label="Climb calculator">
     <div className="chips" role="group" aria-label="Example climbs">
      {PRESETS.map(p => (
       <button key={p.label} type="button" className="chip" aria-pressed={distanceText === p.distance && gradientText === p.gradient}
        onClick={() => { setDistanceText(p.distance); setGradientText(p.gradient); }}>{p.label}</button>
      ))}
     </div>
     <div className="field-row">
      <div className="field">
       <label htmlFor="distance">Climb length (km)</label>
       <input id="distance" inputMode="decimal" type="number" min={0.1} max={100} step="any" value={distanceText} onChange={touched(setDistanceText)}/>
      </div>
      <div className="field">
       <label htmlFor="gradient">Average gradient (%)</label>
       <input id="gradient" inputMode="decimal" type="number" min={0} max={25} step="any" value={gradientText} onChange={touched(setGradientText)}/>
      </div>
     </div>
     <div className="field-row">
      <div className="field">
       <label htmlFor="rider">Your weight (kg)</label>
       <input id="rider" inputMode="decimal" type="number" min={30} max={200} step="any" value={riderText} onChange={touched(setRiderText)}/>
      </div>
      <div className="field">
       <label htmlFor="bike">Bike and kit (kg)</label>
       <input id="bike" inputMode="decimal" type="number" min={3} max={40} step="any" value={bikeText} onChange={touched(setBikeText)}/>
      </div>
     </div>

     <div className="chips" role="group" aria-label="What do you want to work out?">
      <button type="button" className="chip" aria-pressed={mode === 'power'} onClick={() => setMode('power')}>Time from my power</button>
      <button type="button" className="chip" aria-pressed={mode === 'time'} onClick={() => setMode('time')}>Power for a target time</button>
     </div>
     {mode === 'power' ? (
      <div className="field">
       <label htmlFor="power">Average power you can hold (W)</label>
       <input id="power" inputMode="numeric" type="number" min={30} max={2000} value={powerText} onChange={touched(setPowerText)}/>
      </div>
     ) : (
      <div className="field">
       <label htmlFor="time">Target time (h:mm:ss or mm:ss)</label>
       <input id="time" inputMode="numeric" value={timeText} onChange={touched(setTimeText)} placeholder="e.g. 45:00"/>
      </div>
     )}
     <div className="field">
      <label htmlFor="cftp">Your FTP (W, optional)</label>
      <input id="cftp" inputMode="numeric" type="number" min={50} max={700} placeholder="Shows the effort as % FTP" value={ftpText} onChange={touched(setFtpText)}/>
     </div>

     <details className="field">
      <summary>Model assumptions</summary>
      <div className="field-row" style={{marginTop: 10}}>
       <div className="field">
        <label htmlFor="cda">Drag area, CdA (m²)</label>
        <input id="cda" inputMode="decimal" type="number" min={0.15} max={0.8} step="0.01" value={cdaText} onChange={touched(setCdaText)}/>
        <small>0.40 is typical on the hoods.</small>
       </div>
       <div className="field">
        <label htmlFor="crr">Rolling resistance, Crr</label>
        <input id="crr" inputMode="decimal" type="number" min={0.001} max={0.03} step="0.001" value={crrText} onChange={touched(setCrrText)}/>
        <small>0.005 suits good road tyres on asphalt.</small>
       </div>
      </div>
      <small>No wind, air density 1.2 kg/m³, drivetrain efficiency 97.5%.</small>
     </details>
     <small className="muted">Nothing you enter is sent or stored.</small>
    </form>

    <div className="tool-results">
     <div className="result" aria-live="polite">
      {result ? (
       <>
        <div className="stat-row">
         {mode === 'power'
          ? <div><span>Estimated time</span><strong>{formatClock(result.seconds)}</strong></div>
          : <div><span>Power needed</span><strong>{Math.round(result.watts)} W</strong></div>}
         <div><span>W/kg</span><strong>{result.wkg.toFixed(2)}</strong></div>
         <div><span>Speed</span><strong>{result.kmh.toFixed(1)} km/h</strong></div>
         <div><span>VAM</span><strong>{Math.round(result.vam).toLocaleString('en-GB')} m/h</strong></div>
        </div>
        <p className="small muted" style={{marginTop: 0}}>
         {input.distanceKm} km at {input.gradientPct}% · {Math.round(result.gainM).toLocaleString('en-GB')} m of climbing · {Math.round((input.riderKg + input.bikeKg) * 10) / 10} kg in total
         {mode === 'time' && ` · ${formatClock(result.seconds)}`}
        </p>
        {zone && (
         <p style={{margin: '0 0 12px'}}>
          <strong className="num">{Math.round(ftpShare! * 100)}% of FTP</strong>, in <strong>{zone.zone} {zone.name}</strong>. {zone.use}
         </p>
        )}
        {pacingNote && <p className="note" role="status" style={{margin: '0 0 12px'}}>{pacingNote}</p>}
        <h2 className="result-title">Where your power goes</h2>
        <PowerSplit result={result}/>
        <h2 className="result-title">What would change it</h2>
        <ul className="small" style={{margin: 0, paddingLeft: '1.1em'}}>
         <li><strong>1 kg lighter:</strong> {lighter}</li>
         {stronger && <li><strong>{stronger.label}:</strong> {stronger.text}</li>}
        </ul>
       </>
      ) : (
       <ul style={{margin: 0, paddingLeft: '1.1em'}}>{errors.map(error => <li key={error} role="alert" style={{color: '#ffb84d'}}>{error}</li>)}</ul>
      )}
     </div>
    </div>
   </div>

   <div className="wrap">
    <div className="prose">
     <h2 id="use">How to use the estimate</h2>
     <p>
      Enter the climb, your weight and your bike, then either the average power you expect to hold or the time you’re aiming for. <strong>Time
      from my power</strong> tells you roughly how long the climb will take at a steady effort. <strong>Power for a target time</strong> tells
      you what that goal asks of you; add your FTP to see it as a percentage of FTP and a training zone, so you can judge whether it’s realistic.
     </p>

     <h2 id="wkg">Why W/kg decides most climbs</h2>
     <p>
      Pedalling power goes into three things: lifting you and the bike against gravity, rolling resistance from the tyres, and pushing air
      out of the way. On the flat, air resistance takes most of it. On a climb you’re slower and fighting gravity, so the split flips. In the
      example above, <strong>{pct(example.share.gravity)}</strong> of the power goes into lifting rider and bike
      {flat ? <>, while the same {Math.round(example.watts)} W on flat road would push <strong>{pct(flat.share.aero)}</strong> of it into the air</> : null}.
     </p>
     <p>
      That’s why power-to-weight (<abbr title="watts per kilogram">W/kg</abbr>) is the number most climbers watch: once gravity dominates, climb time
      depends mostly on power divided by total mass. Aerodynamics still counts on shallow gradients and fast climbs, which is why the drag area
      is adjustable under <em>Model assumptions</em>. <Link to="/tools/power-zones/" data-track="related_resource_selected">The power zone calculator</Link> shows
      your W/kg at FTP, and <Link to="/guides/watts-per-kilogram/" data-track="related_resource_selected">watts per kilogram explained</Link> shows
      where W/kg stops predicting speed.
     </p>

     <h2 id="pacing">Pacing a climb</h2>
     <p>
      On a steady gradient, holding an even power is close to the most efficient way to the top; if the gradient varies, pushing slightly
      harder on the steep ramps and easing a little on the flatter sections can help. The mistake most riders make is starting too hard: the
      first minutes feel easy, and the cost arrives later. Pace by power, not speed, because speed swings with every change in gradient.
      <Link to="/guides/pacing-a-climb/" data-track="related_resource_selected">How to pace a long climb</Link> works through the numbers,
      and <Link to="/guides/gearing-for-climbs/" data-track="related_resource_selected">gearing for climbs</Link> turns your climbing speed into the gears you need.
     </p>
     <ul>
      <li><strong>Climbs up to about 20 minutes:</strong> efforts around threshold (Z4) are common for trained riders.</li>
      <li><strong>Climbs of 30–60 minutes:</strong> high tempo to low threshold (upper Z3 to low Z4) is usually more sustainable.</li>
      <li><strong>Longer climbs, or several in a day:</strong> tempo and endurance efforts leave something for the rest of the ride.</li>
     </ul>
     <p>
      These are starting points, not rules. Your own zones come from your FTP — see{' '}
      <Link to="/guides/ftp-and-power-zones/">FTP and power zones</Link> for how it’s estimated.
     </p>

     <h2 id="limits">What the estimate leaves out</h2>
     <ul>
      <li><strong>Wind.</strong> A headwind slows you; a tailwind helps. The model assumes still air.</li>
      <li><strong>Gradient changes.</strong> An average gradient hides steep ramps and easier sections, so real climbs can take a little longer.</li>
      <li><strong>Altitude.</strong> Thinner air reduces drag slightly, but it also reduces the power most riders can sustain.</li>
      <li><strong>Road and tyres.</strong> Rough surfaces and heavier tyres raise rolling resistance.</li>
      <li><strong>Riding in a group.</strong> Drafting matters less on climbs than on the flat, but it isn’t zero.</li>
      <li><strong>Fatigue and heat.</strong> Power you can hold fresh may not be there after three hours in the heat.</li>
     </ul>

     <h2 id="method">Methodology</h2>
     <p>
      The calculator uses the standard steady-state model of road cycling power: power at the pedals equals the force of gravity along the
      slope, plus rolling resistance, plus aerodynamic drag, multiplied by speed and divided by drivetrain efficiency. It solves for the speed a
      given power produces, or the power a given speed needs. Defaults: CdA 0.40 m², Crr 0.005, air density 1.2 kg/m³ (near sea level),
      drivetrain efficiency 97.5% and g = 9.81 m/s², with no wind and no acceleration. VAM is metres climbed per hour. W/kg uses your body
      weight only. Alpe d’Huez uses its commonly quoted 13.8 km at 8.1%.
     </p>
     <h3>Sources</h3>
     <ul>
      <li>Martin, J. C., Milliken, D. L., Cobb, J. E., McFadden, K. L. and Coggan, A. R. (1998). Validation of a mathematical model for road cycling power. <em>Journal of Applied Biomechanics</em>, 14(3), 276–291.</li>
     </ul>

     <NextSteps items={[
      {to: '/tools/power-zones/', label: 'Power zone calculator', why: 'Your zones in watts and your W/kg at FTP.'},
      {to: '/guides/endurance-threshold-vo2/', label: 'Threshold and VO2max workouts', why: 'The sessions that raise climbing power.'},
      {to: '/tools/workout-builder/', label: 'Build a climbing workout', why: 'Threshold intervals, downloaded as a FIT file.'},
     ]}/>
    </div>
   </div>
   <AdSlot slot="tool"/>
  </PublicLayout>
 );
}
