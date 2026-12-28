import {useEffect, useId, useState} from 'react';
import {Link} from 'react-router-dom';
import {getBlockResponse, type CyclingRideType} from '../api/trends';
import {
 axisRange, blockFinding, blockRuns, DURATION_LABEL, DURATIONS, efText, highText, hoursText, isBlockResponse,
 planText, powerText, type BlockResponse as Data, type BlockWeek, type Duration,
} from '../utils/blockResponse';
import ChartHeading from './ChartHeading';
import RuleNote from './RuleNote';
import './blockResponse.css';

const WIDTH = 360;
const LEFT = 34;
const RIGHT = 6;
// Lines differ by stroke and marker as well as colour: 5-minute solid with circles, 20-minute dashed with squares,
// Efficiency Factor dotted with diamonds.
const LINES: Record<Duration | 'ef', {color: string; dash?: string; marker: 'circle' | 'square' | 'diamond'; name: string}> = {
 '300': {color: '#ffb84d', marker: 'circle', name: 'Best 5 min'},
 '1200': {color: '#8ecbff', dash: '6 4', marker: 'square', name: 'Best 20 min'},
 ef: {color: '#9cff78', dash: '2 3', marker: 'diamond', name: 'Efficiency Factor'},
};
// Each strip: its top, height and title. Block runs sit in the top row, recovery letters in a row of their own
// below it, and dose bars under the response lines on the same weeks.
const PLAN = {top: 2, height: 14};
const POWER = {top: 46, height: 82, title: 'Best 5 and 20 min (W)'};
const EF = {top: 148, height: 44, title: 'Efficiency Factor'};
const HOURS = {top: 212, height: 36, title: 'Riding hours'};
const LOAD = {top: 268, height: 36, title: 'Training load'};
const HIGH = {top: 324, height: 36, title: 'High-intensity share'};
const HEIGHT = 380;

const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});

function Marker({kind, x, y, color}: {kind: 'circle' | 'square' | 'diamond'; x: number; y: number; color: string}) {
 if (kind === 'circle') return <circle cx={x} cy={y} r={2.6} fill={color}/>;
 if (kind === 'square') return <rect x={x - 2.4} y={y - 2.4} width={4.8} height={4.8} fill={color}/>;
 return <path d={`M${x} ${y - 3.2}L${x + 3.2} ${y}L${x} ${y + 3.2}L${x - 3.2} ${y}Z`} fill={color}/>;
}

/** A line that breaks wherever a week has no value, with a marker on every value. */
function Line({values, x, y, style}: {values: (number | null)[]; x: (index: number) => number; y: (value: number) => number; style: typeof LINES['ef']}) {
 let path = '';
 values.forEach((value, index) => {
  if (value === null) return;
  path += `${index > 0 && values[index - 1] !== null ? 'L' : 'M'}${x(index).toFixed(1)} ${y(value).toFixed(1)}`;
 });
 return <g>
  <path d={path} fill="none" stroke={style.color} strokeWidth={1.8} strokeDasharray={style.dash}/>
  {values.map((value, index) => value === null ? null : <Marker key={index} kind={style.marker} x={x(index)} y={y(value)} color={style.color}/>)}
 </g>;
}

// Bars scale to the round top their axis is labelled with, so a label never overstates a bar.
function Bars({values, strip, x, slot, color, step, unit = ''}: {
 values: number[]; strip: {top: number; height: number}; x: (index: number) => number; slot: number; color: string; step: number; unit?: string;
}) {
 const max = axisRange([0, ...values], step)[1];
 return <g>
  {values.map((value, index) => {
   const height = value / max * strip.height;
   return value > 0 ? <rect key={index} x={x(index) - slot * 0.32} y={strip.top + strip.height - height} width={slot * 0.64} height={Math.max(height, 1)} rx={1} fill={color}/> : null;
  })}
  <text x={LEFT - 4} y={strip.top + 8} textAnchor="end" className="block-axis">{max}{unit}</text>
  <text x={LEFT - 4} y={strip.top + strip.height} textAnchor="end" className="block-axis">0</text>
 </g>;
}

function Timeline({data, selected, onSelect}: {data: Data; selected: number; onSelect: (index: number) => void}) {
 const prefix = `block${useId().replace(/:/g, '')}`;
 const {weeks} = data;
 const slot = (WIDTH - LEFT - RIGHT) / weeks.length;
 const x = (index: number) => LEFT + slot * (index + 0.5);
 const powerValues = weeks.flatMap(week => DURATIONS.map(duration => week.best_power[duration]?.watts ?? null));
 const [powerLow, powerHigh] = axisRange(powerValues, 20);
 const [efLow, efHigh] = axisRange(weeks.map(week => week.ef), 0.1);
 const scale = (strip: {top: number; height: number}, low: number, high: number) =>
  (value: number) => strip.top + strip.height - (value - low) / (high - low) * strip.height;
 const last = weeks.length - 1;
 return <svg className="block-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="group"
  aria-label="Training dose and fitness by week; the table under the chart lists every value">
  <defs>
   <pattern id={`${prefix}-recovery`} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <line x1={0} y1={0} x2={0} y2={5} stroke="#3a4558" strokeWidth={2}/>
   </pattern>
  </defs>
  {/* Recovery weeks are hatched from top to bottom and lettered R, so they never rely on colour. */}
  {weeks.map((week, index) => week.plan?.recovery ? <g key={week.start}>
   <rect x={LEFT + slot * index} y={PLAN.top + PLAN.height} width={slot} height={HEIGHT - PLAN.height - 20} fill={`url(#${prefix}-recovery)`} opacity={0.55}/>
   <text x={x(index)} y={PLAN.top + PLAN.height + 12} textAnchor="middle" className="block-axis block-recovery">R</text>
  </g> : null)}
  {blockRuns(weeks).map(run => {
   const width = slot * (run.last - run.first + 1);
   return <g key={`${run.name}-${run.first}`}>
    <rect x={LEFT + slot * run.first + 1} y={PLAN.top} width={width - 2} height={PLAN.height} rx={3} className="block-run"/>
    <line x1={LEFT + slot * run.first} x2={LEFT + slot * run.first} y1={PLAN.top} y2={HEIGHT - 20} className="block-edge"/>
    <text x={LEFT + slot * run.first + 4} y={PLAN.top + 10} className="block-axis block-run-label">
     {width > run.name.length * 7 + 6 ? run.name : run.name[0]}</text>
   </g>;
  })}
  {[POWER, EF, HOURS, LOAD, HIGH].map(strip => <g key={strip.title}>
   <text x={LEFT} y={strip.top - 5} className="block-axis block-strip-title">{strip.title}</text>
   <line x1={LEFT} x2={WIDTH - RIGHT} y1={strip.top + strip.height} y2={strip.top + strip.height} className="block-grid"/>
  </g>)}
  <text x={LEFT - 4} y={POWER.top + 8} textAnchor="end" className="block-axis">{powerHigh}</text>
  <text x={LEFT - 4} y={POWER.top + POWER.height} textAnchor="end" className="block-axis">{powerLow}</text>
  {DURATIONS.map(duration => <Line key={duration} values={weeks.map(week => week.best_power[duration]?.watts ?? null)}
   x={x} y={scale(POWER, powerLow, powerHigh)} style={LINES[duration]}/>)}
  <text x={LEFT - 4} y={EF.top + 8} textAnchor="end" className="block-axis">{efHigh.toFixed(1)}</text>
  <text x={LEFT - 4} y={EF.top + EF.height} textAnchor="end" className="block-axis">{efLow.toFixed(1)}</text>
  <Line values={weeks.map(week => week.ef)} x={x} y={scale(EF, efLow, efHigh)} style={LINES.ef}/>
  <Bars values={weeks.map(week => week.hours)} strip={HOURS} x={x} slot={slot} color="#758092" step={1} unit=" h"/>
  <Bars values={weeks.map(week => week.load)} strip={LOAD} x={x} slot={slot} color="#8ecbff" step={50}/>
  <Bars values={weeks.map(week => week.high_pct ?? 0)} strip={HIGH} x={x} slot={slot} color="#ff7070" step={10} unit="%"/>
  {weeks.map((week, index) => <g key={week.start} className="block-week" role="button" tabIndex={0} aria-pressed={index === selected}
   aria-label={`${index === last ? 'This week' : `Week of ${shortDate(week.start)}`}: ${hoursText(week.hours)}, load ${week.load}`}
   onClick={() => onSelect(index)} onFocus={() => onSelect(index)}
   onKeyDown={event => {
    // SVG groups have no built-in button keys, and Space would scroll the page.
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onSelect(index);
   }}>
   <rect x={LEFT + slot * index} y={PLAN.top + PLAN.height} width={slot} height={HEIGHT - PLAN.height - 20}
    className={index === selected ? 'block-hit block-selected' : 'block-hit'}/>
   {(index === last || (index % 4 === 0 && last - index > 3)) && <text x={index === last ? WIDTH - RIGHT : x(index)} y={HEIGHT - 6}
    textAnchor={index === last ? 'end' : 'middle'} className="block-axis">{index === last ? 'This wk' : shortDate(week.start)}</text>}
  </g>)}
 </svg>;
}

function WeekDetail({data, week, isLatest}: {data: Data; week: BlockWeek; isLatest: boolean}) {
 return <div className="block-detail" aria-live="polite">
  <strong>{isLatest ? 'This week, so far' : `Week of ${shortDate(week.start)}`} · {planText(week)}</strong>
  <dl>
   <div><dt>Riding</dt><dd>{hoursText(week.hours)} · {week.rides} {week.rides === 1 ? 'ride' : 'rides'}</dd></div>
   <div><dt>Training load</dt><dd>{week.load}</dd></div>
   <div><dt>High intensity</dt><dd>{highText(week)}</dd></div>
   {DURATIONS.map(duration => <div key={duration}><dt>Best {DURATION_LABEL[duration]}</dt><dd>{powerText(week, duration, data.rule)}</dd></div>)}
   <div><dt>Efficiency Factor</dt><dd>{efText(week, data.rule)}</dd></div>
  </dl>
 </div>;
}

// One timeline of weekly training dose (hours, load, high-intensity share) under rolling best 5 and 20-minute power
// and Efficiency Factor on steady rides, with the plan's blocks and recovery weeks marked. The table is the text
// alternative; tapping or focusing a week shows its values, so nothing depends on hover.
export default function BlockResponse({athleteId, rideType}: {athleteId?: string; rideType: CyclingRideType}) {
 const id = useId();
 const [data, setData] = useState<Data | null>(null);
 const [error, setError] = useState('');
 const [attempt, setAttempt] = useState(0);
 const [picked, setPicked] = useState<number>();

 useEffect(() => {
  const controller = new AbortController();
  setData(null);
  setError('');
  setPicked(undefined);
  getBlockResponse(athleteId, rideType, controller.signal).then(result => {
   if (!isBlockResponse(result)) throw new Error('Unexpected response');
   setData(result);
  }).catch(() => { if (!controller.signal.aborted) setError('Training and fitness by week isn’t available right now.'); });
  return () => controller.abort();
 }, [athleteId, rideType, attempt]);

 const heading = `${id}-title`;
 if (error) return <section className="training-analysis-panel block-response" aria-labelledby={heading}>
  <ChartHeading id={heading} kind="Training and fitness by week" finding="Couldn’t load this chart"/>
  <p role="status">{error}</p>
  <button type="button" className="outline" onClick={() => setAttempt(previous => previous + 1)}>Try again</button>
 </section>;
 if (!data) return <section className="training-analysis-panel block-response" aria-busy="true">
  <p role="status">Loading training and fitness by week…</p></section>;

 const {weeks, rule} = data;
 const last = weeks.length - 1;
 const selected = picked ?? last;
 const hasPlan = weeks.some(week => week.plan);
 const weekName = (start: string) => start === weeks[last].start ? 'This week' : shortDate(start);
 const rideLink = (week: BlockWeek, duration: Duration) => {
  const best = week.best_power[duration];
  const text = powerText(week, duration, rule);
  return best && !athleteId ? <Link to={`/activities/${best.ride_id}`}>{text}</Link> : text;
 };
 return <section className="training-analysis-panel block-response" aria-labelledby={heading}>
  <ChartHeading id={heading} kind="Training and fitness by week" finding={blockFinding(data, shortDate)}/>
  <p>This shows when your fitness changed next to what you rode. It shows timing, not proof that one block caused a change:
   rest, illness, heat and testing change these numbers too.</p>
  {!hasPlan && <p className="block-note">No weekly plans in these weeks, so no blocks are marked. Weeks planned on This Week show their block here.</p>}
  <ul className="block-legend" aria-label="Chart key">
   {(['300', '1200', 'ef'] as const).map(key => <li key={key}>
    <svg width="26" height="10" aria-hidden="true"><line x1="1" x2="25" y1="5" y2="5" stroke={LINES[key].color} strokeWidth="2" strokeDasharray={LINES[key].dash}/>
     <Marker kind={LINES[key].marker} x={13} y={5} color={LINES[key].color}/></svg>
    {LINES[key].name}{key === 'ef' ? ` (steady ${data.ef_setting} rides)` : ''}</li>)}
   <li><span className="block-swatch block-swatch-recovery" aria-hidden="true"/>R: recovery week</li>
  </ul>
  <Timeline data={data} selected={selected} onSelect={setPicked}/>
  <WeekDetail data={data} week={weeks[selected]} isLatest={selected === last}/>
  <p className="block-note">A line has a gap where too few rides support a value: the best power needs {rule.min_power_rides} rides
   with that effort in the {rule.power_days} days to the end of the week, and Efficiency Factor {rule.min_steady_rides} steady rides in {rule.ef_days} days.</p>
  <details className="block-table">
   <summary>Show the numbers</summary>
   <div className="block-table-scroll">
    <table>
     <caption>Training and fitness by week, newest first</caption>
     <thead><tr><th scope="col">Week</th><th scope="col">Plan</th><th scope="col">Riding</th><th scope="col">Load</th>
      <th scope="col">High intensity</th><th scope="col">Best 5 min</th><th scope="col">Best 20 min</th><th scope="col">EF</th></tr></thead>
     <tbody>{[...weeks].reverse().map(week => <tr key={week.start}>
      <th scope="row">{weekName(week.start)}</th>
      <td>{week.plan ? planText(week) : '—'}</td>
      <td>{hoursText(week.hours)}</td><td>{week.load}</td><td>{highText(week)}</td>
      <td>{rideLink(week, '300')}</td><td>{rideLink(week, '1200')}</td><td>{efText(week, rule)}</td>
     </tr>)}</tbody>
    </table>
   </div>
  </details>
  <RuleNote confirmed={data.rule_confirmed}>
   <p>Riding hours are the moving time of each week’s rides; training load is the same load as the fitness chart, with
    strength sessions included when all cycling is shown. High-intensity share is the share of the week’s
    {data.high_metric === 'power' ? ' power' : ' heart-rate'} zone time in Zones {rule.high_zones.join(' and ')}.</p>
   <p>Each week’s best 5 and 20-minute power is the highest from rides in the {rule.power_days} days up to the end of that
    week, measured power only. Efficiency Factor (normalized power ÷ average heart rate) is the average of steady
    endurance rides in the {rule.ef_days} days up to the end of the week, using the same steady-ride rule as Aerobic progress.
    Blocks and recovery weeks come from your weekly plans.</p>
  </RuleNote>
 </section>;
}
