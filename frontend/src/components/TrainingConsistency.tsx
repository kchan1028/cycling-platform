import {useState} from 'react';
import ChartHeading from './ChartHeading';
import RuleNote from './RuleNote';
import {
 type Consistency, type ConsistencyMetric, consistencyFinding, dayLabel, lastYear, levels, monthTotal, months, rampFinding,
 weekLabel, weekStart, weekText,
} from '../utils/trainingConsistency';
import './trainingConsistency.css';

const WEEKDAYS = [['M', 'Monday'], ['T', 'Tuesday'], ['W', 'Wednesday'], ['T', 'Thursday'], ['F', 'Friday'], ['S', 'Saturday'], ['S', 'Sunday']];
const KEY = [
 {kind: 'trained', level: 2, label: 'Trained (bigger square, more load or time)'},
 {kind: 'rest', level: 0, label: 'Rest day'},
 {kind: 'planned', level: 0, label: 'Planned, not ridden'},
 {kind: 'paused', level: 0, label: 'Paused: sick or injured'},
 {kind: 'no_data', level: 0, label: 'No data'},
] as const;

function Heatmap({consistency, today}: {consistency: Consistency; today: string}) {
 const [metric, setMetric] = useState<ConsistencyMetric>('load');
 // The last 365 days, the same window as the heading (the reply starts a few days earlier, on a Monday, for the weeks).
 const days = lastYear(consistency.days);
 const [picked, setPicked] = useState(days.length - 1);
 const level = levels(days, metric);
 const selected = days[picked];
 const index = new Map(days.map((day, position) => [day.date, position]));

 return <section className="training-analysis-panel" aria-label="Training consistency">
  <ChartHeading kind="Training consistency" finding={consistencyFinding(days, metric)}/>
  <fieldset className="consistency-metric">
   <legend>Shade days by</legend>
   {(['load', 'hours'] as const).map(value => <label key={value}>
    <input type="radio" name="consistency-metric" value={value} checked={metric === value} onChange={() => setMetric(value)}/>
    {value === 'load' ? 'Training load' : 'Hours'}
   </label>)}
  </fieldset>
  {selected && <p className="consistency-readout" role="status">{dayLabel(selected, today)}</p>}
  <div className="consistency-months">
   {months(days).map(month => {
    const cells = [...Array(month.offset).fill(null), ...month.days];
    const rows = Array.from({length: Math.ceil(cells.length / 7)}, (_, row) => cells.slice(row * 7, row * 7 + 7));
    return <table key={month.key} className="consistency-month">
     <caption><strong>{month.label}</strong> <span>{monthTotal(month.days, metric)}</span></caption>
     <thead><tr>{WEEKDAYS.map(([letter, name], column) => <th key={column} scope="col"><abbr title={name}>{letter}</abbr></th>)}</tr></thead>
     <tbody>{rows.map((row, number) => <tr key={number}>
      {row.map((day, column) => day ? <td key={column} title={dayLabel(day, today)} data-date={day.date}
       onClick={() => setPicked(index.get(day.date)!)}>
       <span aria-hidden="true" data-level={level(day)}
        className={`consistency-day is-${day.kind}${day.date === selected?.date ? ' is-selected' : ''}${day.date === today ? ' is-today' : ''}`}/>
       <span className="sr-only">{dayLabel(day, today)}</span>
      </td> : <td key={column} aria-hidden="true"/>)}
     </tr>)}</tbody>
    </table>;
   })}
  </div>
  <ul className="consistency-key" aria-label="Key">
   {KEY.map(item => <li key={item.kind}><span className={`consistency-day is-${item.kind}`} data-level={item.level} aria-hidden="true"/>{item.label}</li>)}
  </ul>
  <p>Tap a day to see its {metric === 'load' ? 'load' : 'hours'}. Squares come in four sizes, each a quarter of your own training days: the biggest are your biggest days.</p>
 </section>;
}

function RampChart({consistency}: {consistency: Consistency}) {
 const {weeks, band} = consistency;
 const [picked, setPicked] = useState(weeks.length - 1);
 const selected = weeks[picked];
 const ramps = weeks.map(week => week.ramp ?? 0);
 const top = Math.max(band.high + 3, ...ramps);
 const bottom = Math.min(-3, ...ramps);
 const height = 160;
 const y = (value: number) => (top - value) / (top - bottom) * height;
 const slot = 10;
 const width = weeks.length * slot;

 return <section className="training-analysis-panel" aria-label="Weekly fitness ramp">
  <ChartHeading kind="Weekly fitness ramp" finding={rampFinding(weeks, band)}/>
  {selected && <p className="consistency-readout" role="status">{weekLabel(selected)}</p>}
  <svg className="consistency-ramp" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img"
   aria-label={`Weekly change in fitness, with the sustainable band from ${band.low} to ${band.high}. Every week is listed in the table below.`}>
   <defs>
    <pattern id="consistency-risk" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
     <rect width="4" height="4" fill="#ffb84d"/><rect width="1.6" height="4" fill="#7a4a10"/>
    </pattern>
   </defs>
   <rect className="consistency-band" x="0" width={width} y={y(band.high)} height={y(band.low) - y(band.high)}/>
   <line className="consistency-band-edge" x1="0" x2={width} y1={y(band.high)} y2={y(band.high)}/>
   <line className="consistency-band-edge" x1="0" x2={width} y1={y(band.low)} y2={y(band.low)}/>
   <line className="consistency-zero" x1="0" x2={width} y1={y(0)} y2={y(0)}/>
   {weeks.map((week, position) => {
    if (week.ramp === null) return null;
    const from = y(Math.max(week.ramp, 0)), to = y(Math.min(week.ramp, 0));
    return <rect key={week.start} x={position * slot + 1.5} width={slot - 3} y={from} height={Math.max(to - from, 1)}
     className={`consistency-bar is-${week.band}${week.partial ? ' is-partial' : ''}${position === picked ? ' is-selected' : ''}`}
     fill={week.at_risk ? 'url(#consistency-risk)' : undefined} onClick={() => setPicked(position)}>
     <title>{weekLabel(week)}</title>
    </rect>;
   })}
  </svg>
  <p className="consistency-axis">Shaded band: a sustainable rise of {band.low} to {band.high} a week. Line: no change.</p>
  {weeks.length > 1 && <label className="training-analysis-slider">
   Explore by week
   <input type="range" min="0" max={weeks.length - 1} value={picked} aria-valuetext={weekLabel(selected)}
    onChange={event => setPicked(Number(event.target.value))}/>
  </label>}
  <ul className="consistency-key" aria-label="Key">
   <li><span className="consistency-swatch is-within" aria-hidden="true"/>Within the band</li>
   <li><span className="consistency-swatch is-above" aria-hidden="true"/>Above the band: striped, at risk</li>
   <li><span className="consistency-swatch is-below" aria-hidden="true"/>Below the band</li>
   <li><span className="consistency-swatch is-partial" aria-hidden="true"/>This week so far (outline)</li>
  </ul>
  <RuleNote confirmed={consistency.band_confirmed}>
   <p>Each bar is how much fitness (the 42-day average of daily training load) changed from the Sunday before to the week’s Sunday.
    A rise of {band.low} to {band.high} a week counts as sustainable. A week that raises fitness by more than {band.high} is a steep ramp,
    at risk of overreaching: This Week warns about the same thing before it happens. Weeks below {band.low} add little fitness or lose some, which suits recovery weeks.</p>
  </RuleNote>
  <details>
   <summary>Every week</summary>
   <table>
    <thead><tr><th scope="col">Week of</th><th scope="col">Change in fitness</th></tr></thead>
    <tbody>{[...weeks].reverse().map(week => <tr key={week.start} className={week.at_risk ? 'consistency-risk-row' : undefined}>
     <th scope="row">{weekStart(week)}</th>
     <td>{weekText(week)}</td>
    </tr>)}</tbody>
   </table>
  </details>
 </section>;
}

export default function TrainingConsistency({consistency, today}: {consistency: Consistency; today: string}) {
 return <>
  <Heatmap consistency={consistency} today={today}/>
  <RampChart consistency={consistency}/>
 </>;
}
