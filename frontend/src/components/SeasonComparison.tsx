import {useEffect, useId, useState, type MouseEvent} from 'react';
import {getSeasonComparison, type CyclingRideType} from '../api/trends';
import {
 hoursSentence, isSeasonComparison, METRICS, metricRange, metricText, metricValue, quarterTicks, seasonFinding,
 type SeasonComparison as Data, type SeasonMetric, type SeasonWeek, type Side,
} from '../utils/seasonComparison';
import ChartHeading from './ChartHeading';
import RuleNote from './RuleNote';
import './seasonComparison.css';

const WIDTH = 360;
const LEFT = 34;
const RIGHT = 6;
const STRIP = {first: 18, height: 56, gap: 26};
const HEIGHT = STRIP.first + METRICS.length * (STRIP.height + STRIP.gap) - STRIP.gap + 20;
// The seasons differ by stroke as well as colour: this one solid, last one dashed and drawn underneath.
const LINES: Record<Side, {color: string; width: number; dash?: string}> = {
 last: {color: '#a3aebf', width: 1.4, dash: '4 3'},
 this: {color: '#8ecbff', width: 2.2},
};

const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
const longDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'});

/** One season's line, broken where a week has no value; a value with a gap on both sides is drawn as a dot. */
function SeasonLine({values, x, y, side}: {values: (number | null)[]; x: (index: number) => number; y: (value: number) => number; side: Side}) {
 const style = LINES[side];
 const known = (index: number) => values[index] !== null && values[index] !== undefined;
 const path = values.map((value, index) => value === null ? ''
  : `${known(index - 1) ? 'L' : 'M'}${x(index).toFixed(1)} ${y(value).toFixed(1)}`).join('');
 return <g>
  <path d={path} fill="none" stroke={style.color} strokeWidth={style.width} strokeDasharray={style.dash} strokeLinejoin="round"/>
  {values.map((value, index) => value === null || known(index - 1) || known(index + 1) ? null
   : <circle key={index} cx={x(index)} cy={y(value)} r={2} fill={style.color}/>)}
 </g>;
}

function Chart({data, selected, onSelect}: {data: Data; selected: number; onSelect: (index: number) => void}) {
 const {weeks} = data;
 const x = (index: number) => LEFT + index / (weeks.length - 1) * (WIDTH - LEFT - RIGHT);
 const bottom = HEIGHT - 20;
 const pick = (event: MouseEvent<SVGSVGElement>) => {
  const box = event.currentTarget.getBoundingClientRect();
  const position = ((event.clientX - box.left) / box.width * WIDTH - LEFT) / (WIDTH - LEFT - RIGHT);
  onSelect(Math.round(Math.min(1, Math.max(0, position)) * (weeks.length - 1)));
 };
 return <svg className="season-compare-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" onClick={pick}
  aria-label="This season and last season by week; the table under the chart lists every value">
  {METRICS.map(({key, title}, position) => {
   const top = STRIP.first + position * (STRIP.height + STRIP.gap);
   const [low, high] = metricRange(weeks, key);
   const y = (value: number) => top + STRIP.height - (value - low) / (high - low) * STRIP.height;
   const label = (value: number) => key === 'ef' ? value.toFixed(1) : String(value);
   const values = (side: Side) => weeks.map(week => metricValue(week[side], key));
   const empty = weeks.every(week => metricValue(week.this, key) === null && metricValue(week.last, key) === null);
   return <g key={key}>
    <text x={LEFT} y={top - 6} className="season-compare-axis season-compare-title">{title}</text>
    <line x1={LEFT} x2={WIDTH - RIGHT} y1={top + STRIP.height} y2={top + STRIP.height} className="season-compare-grid"/>
    {empty ? <text x={LEFT + 6} y={top + STRIP.height / 2 + 4} className="season-compare-axis">Too few rides in either season</text> : <>
     <text x={LEFT - 4} y={top + 8} textAnchor="end" className="season-compare-axis">{label(high)}</text>
     <text x={LEFT - 4} y={top + STRIP.height} textAnchor="end" className="season-compare-axis">{label(low)}</text>
     <SeasonLine values={values('last')} x={x} y={y} side="last"/>
     <SeasonLine values={values('this')} x={x} y={y} side="this"/>
    </>}
   </g>;
  })}
  <line x1={x(selected)} x2={x(selected)} y1={STRIP.first} y2={bottom} className="season-compare-selected"/>
  {quarterTicks(weeks, data.season).map(({index, month}) => <text key={month} x={x(index)} y={HEIGHT - 5}
   className="season-compare-axis">{new Date(2026, month, 15).toLocaleDateString(undefined, {month: 'short'})}</text>)}
 </svg>;
}

function WeekDetail({week, isCurrent}: {week: SeasonWeek; isCurrent: boolean}) {
 const cell = (side: Side, metric: SeasonMetric) => <td>{metricText(week[side], metric)}</td>;
 return <div className="season-compare-detail" aria-live="polite">
  <table>
   <caption>{isCurrent ? 'This week so far' : `Week of ${shortDate(week.start)}`}, beside the week of {longDate(week.last_start)}</caption>
   <thead><tr><td/><th scope="col">This season</th><th scope="col">Last season</th></tr></thead>
   <tbody>{METRICS.map(({key, title}) => <tr key={key}><th scope="row">{title}</th>{cell('this', key)}{cell('last', key)}</tr>)}</tbody>
  </table>
 </div>;
}

// This season's weekly fitness, hours, best power and Efficiency Factor over the same weeks last season, each on its
// own scale. The slider (or a tap on the chart) picks a week, and the table is the full text alternative.
export default function SeasonComparison({athleteId, rideType}: {athleteId?: string; rideType: CyclingRideType}) {
 const id = useId();
 const [data, setData] = useState<Data | null>(null);
 const [failed, setFailed] = useState(false);
 const [attempt, setAttempt] = useState(0);
 const [picked, setPicked] = useState<number>();

 useEffect(() => {
  const controller = new AbortController();
  setData(null);
  setFailed(false);
  setPicked(undefined);
  getSeasonComparison(athleteId, rideType, controller.signal).then(result => {
   if (controller.signal.aborted) return;
   if (!isSeasonComparison(result)) throw new Error('Unexpected response');
   setData(result);
  }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
  return () => controller.abort();
 }, [athleteId, rideType, attempt]);

 const heading = `${id}-title`;
 if (failed) return <section className="training-analysis-panel season-compare" aria-labelledby={heading}>
  <ChartHeading id={heading} kind="This season and last" finding="Couldn’t load this chart"/>
  <p role="status">The season comparison isn’t available right now.</p>
  <button type="button" className="outline" onClick={() => setAttempt(previous => previous + 1)}>Reload season comparison</button>
 </section>;
 if (!data) return <section className="training-analysis-panel season-compare" aria-busy="true">
  <p role="status">Loading this season and last…</p></section>;

 const {weeks, rule, current} = data;
 const selected = picked ?? current;
 const hours = hoursSentence(data);
 const startsLate = data.rides_from !== null && data.rides_from >= weeks[1].last_start;
 return <section className="training-analysis-panel season-compare" aria-labelledby={heading}>
  <ChartHeading id={heading} kind="This season and last" finding={seasonFinding(data)}/>
  {hours && <p>{hours}</p>}
  {startsLate && <p className="season-compare-note">Rides here start on {longDate(data.rides_from!)}. Earlier weeks are blank, and fitness
   reads low for about six weeks after that date.</p>}
  {data.rides_from && <>
   <ul className="season-compare-legend" aria-label="Chart key">
    {(['this', 'last'] as const).map(side => <li key={side}>
     <svg width="26" height="10" aria-hidden="true"><line x1="1" x2="25" y1="5" y2="5" stroke={LINES[side].color}
      strokeWidth={LINES[side].width} strokeDasharray={LINES[side].dash}/></svg>
     {side === 'this' ? `This season (${data.season})` : `Last season (${data.season - 1})`}</li>)}
   </ul>
   <Chart data={data} selected={selected} onSelect={setPicked}/>
   <label className="season-compare-slider">Week to compare
    <input type="range" min={0} max={weeks.length - 1} value={selected} onChange={event => setPicked(Number(event.target.value))}
     aria-valuetext={selected === current ? 'This week' : `Week of ${shortDate(weeks[selected].start)}`}/>
   </label>
   <WeekDetail week={weeks[selected]} isCurrent={selected === current}/>
   <details className="season-compare-table">
    <summary>Show every week</summary>
    <div className="season-compare-scroll">
     <table>
      <caption>This season and last season by week</caption>
      <thead>
       <tr><th scope="col" rowSpan={2}>Week of</th>{METRICS.map(({key, title}) => <th key={key} scope="colgroup" colSpan={2}>{title}</th>)}</tr>
       <tr>{METRICS.flatMap(({key}) => [<th key={`${key}-this`} scope="col">This</th>, <th key={`${key}-last`} scope="col">Last</th>])}</tr>
      </thead>
      <tbody>{weeks.map((week, index) => <tr key={week.start}>
       <th scope="row">{index === current ? 'This week' : shortDate(week.start)}</th>
       {METRICS.flatMap(({key}) => [<td key={`${key}-this`}>{metricText(week.this, key)}</td>, <td key={`${key}-last`}>{metricText(week.last, key)}</td>])}
      </tr>)}</tbody>
     </table>
    </div>
   </details>
  </>}
  <RuleNote confirmed={data.rule_confirmed}>
   <p>A season is a calendar year. Each week is compared with the week exactly 52 weeks earlier, so the weekdays line up and dates
    differ by a day or two. This week and its pair last season both count only up to today’s weekday.</p>
   <p>Fitness is the 42-day average load from the fitness chart, at the end of each week (or today). Best 5 and 20-minute power is the highest
    measured in the {rule.power_days} days up to the end of the week, and needs {rule.min_power_rides} rides with that effort.
    Efficiency Factor (normalized power ÷ average heart rate) averages steady {data.ef_setting} rides over {rule.ef_days} days, and needs {rule.min_steady_rides}.
    With fewer rides the line has a gap.</p>
  </RuleNote>
 </section>;
}
