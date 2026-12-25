import {useEffect, useId, useState} from 'react';
import {getPowerAtHeartRate, type CyclingRideType} from '../api/trends';
import {
 bandChoices, bandSeries, defaultBand, heartRateFinding, isPowerAtHeartRate, leftOutNotes, monthName, monthShort, seriesSentence, wattRange,
 type BandSeries, type PowerAtHeartRate as Data, type Setting,
} from '../utils/powerAtHeartRate';
import ChartHeading from './ChartHeading';
import MissingData from './MissingData';
import RuleNote from './RuleNote';
import './powerAtHeartRate.css';

const WIDTH = 360;
const HEIGHT = 200;
const PAD = {left: 34, right: 14, top: 18, bottom: 26};
// Outdoor is a filled circle on a solid line and indoor a hollow square on a dashed one, as in Aerobic progress: shape and
// stroke tell them apart, not only colour.
const STYLE: Record<Setting, {color: string; dash?: string; label: string}> = {
 outdoor: {color: '#9cff78', label: 'Outdoor'},
 indoor: {color: '#8ecbff', dash: '7 5', label: 'Indoor'},
};

function Marker({setting, x, y, title}: {setting: Setting; x: number; y: number; title?: string}) {
 const {color} = STYLE[setting];
 return <g>{title && <title>{title}</title>}
  {setting === 'outdoor' ? <circle cx={x} cy={y} r="4" fill={color}/>
   : <rect x={x - 5} y={y - 5} width="10" height="10" fill="#121823" stroke={color} strokeWidth="2"/>}
 </g>;
}

function Chart({series, months, label}: {series: BandSeries[]; months: string[]; label: string}) {
 const [low, high] = wattRange(series);
 const x = (index: number) => PAD.left + index / (months.length - 1) * (WIDTH - PAD.left - PAD.right);
 const y = (watts: number) => HEIGHT - PAD.bottom - (watts - low) / (high - low) * (HEIGHT - PAD.top - PAD.bottom);
 return <svg className="heart-rate-power-chart" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={label}>
  {[low, (low + high) / 2, high].map(watts => <g key={watts}>
   <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(watts)} y2={y(watts)} className="heart-rate-power-grid"/>
   <text x={PAD.left - 5} y={y(watts) + 4} textAnchor="end" className="heart-rate-power-axis">{watts}</text>
  </g>)}
  <text x={PAD.left - 5} y={9} textAnchor="end" className="heart-rate-power-axis">W</text>
  {/* Every other month, ending with this one, so the labels fit a narrow phone. */}
  {months.map((month, index) => (months.length - 1 - index) % 2 === 0 && <text key={month} x={x(index)} y={HEIGHT - 8}
   textAnchor="middle" className="heart-rate-power-axis">{monthShort(month)}</text>)}
  {series.map(({setting, months: values}) => {
   // The line breaks where a month has too little riding.
   const path = values.map(({watts}, index) => watts === null ? ''
    : `${index && values[index - 1].watts !== null ? 'L' : 'M'}${x(index).toFixed(1)} ${y(watts).toFixed(1)}`).join('');
   return <path key={setting} d={path} fill="none" stroke={STYLE[setting].color} strokeWidth="2.2" strokeDasharray={STYLE[setting].dash}/>;
  })}
  {/* Outdoor circles last: they fit inside the indoor squares, so both show when the two settings have the same watts. */}
  {(['indoor', 'outdoor'] as const).flatMap(setting => series.filter(item => item.setting === setting)).map(({setting, months: values}) =>
   <g key={setting}>{values.map(({month, watts}, index) => watts !== null && <Marker key={month} setting={setting} x={x(index)} y={y(watts)}
    title={`${monthName(month)}, ${STYLE[setting].label.toLowerCase()}: ${watts} W`}/>)}</g>)}
 </svg>;
}

// Average watts at one heart rate for each of the last 12 months, indoor and outdoor apart. The rider picks the heart rate;
// the month table is the full text alternative.
export default function PowerAtHeartRate({athleteId, rideType}: {athleteId?: string; rideType: CyclingRideType}) {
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
  getPowerAtHeartRate(athleteId, rideType, controller.signal).then(result => {
   if (controller.signal.aborted) return;
   if (!isPowerAtHeartRate(result)) throw new Error('Unexpected response');
   setData(result);
  }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
  return () => controller.abort();
 }, [athleteId, rideType, attempt]);

 const heading = `${id}-title`;
 if (failed) return <section className="training-analysis-panel heart-rate-power" aria-labelledby={heading}>
  <ChartHeading id={heading} kind="Power at the same heart rate" finding="Couldn’t load this chart"/>
  <p role="status">Power at the same heart rate isn’t available right now.</p>
  <button type="button" className="outline" onClick={() => setAttempt(previous => previous + 1)}>Reload power at the same heart rate</button>
 </section>;
 if (!data) return <section className="training-analysis-panel heart-rate-power" aria-busy="true">
  <p role="status">Loading power at the same heart rate…</p></section>;

 const {rule} = data;
 const bpm = picked ?? defaultBand(data);
 const series = bpm === undefined ? [] : bandSeries(data, bpm);
 const band = series[0];
 const notes = leftOutNotes(data);
 const finding = heartRateFinding(data, bpm);
 return <section className="training-analysis-panel heart-rate-power" aria-labelledby={heading}>
  <ChartHeading id={heading} kind="Power at the same heart rate" finding={finding}/>
  <p>More watts at the same heart rate usually means better aerobic fitness. Heat, fatigue, long rides and caffeine move heart rate too.</p>
  {band ? <>
   <label className="heart-rate-power-pick">Heart rate
    <select value={bpm} onChange={event => setPicked(Number(event.target.value))}>
     {bandChoices(data).map(choice => <option key={choice} value={choice}>{choice} bpm</option>)}
    </select>
   </label>
   <ul className="heart-rate-power-legend" aria-label="Chart key">
    {series.map(({setting}) => <li key={setting}>
     <svg width="34" height="14" aria-hidden="true">
      <line x1="2" x2="22" y1="7" y2="7" stroke={STYLE[setting].color} strokeWidth="2.2" strokeDasharray={STYLE[setting].dash}/>
      <Marker setting={setting} x={28} y={7}/>
     </svg>{STYLE[setting].label}</li>)}
   </ul>
   <Chart series={series} months={data.months}
    label={`Average watts at ${band.low} to ${band.high} bpm by month. ${series.map(seriesSentence).join('. ')}. The table under the chart lists every month.`}/>
   {/* The heading names the fuller setting; the other one gets its own sentence. */}
   {series.map(item => ({setting: item.setting, text: seriesSentence(item)})).filter(({text}) => text !== finding)
    .map(({setting, text}) => <p key={setting}>{text}.</p>)}
   <details className="heart-rate-power-table">
    <summary>Show every month</summary>
    <div className="heart-rate-power-scroll">
     <table>
      <caption>Average watts at {band.low} to {band.high} bpm</caption>
      <thead><tr><th scope="col">Month</th>{series.map(({setting}) => <th key={setting} scope="col">{STYLE[setting].label}</th>)}</tr></thead>
      <tbody>{data.months.map((month, index) => <tr key={month}>
       <th scope="row">{monthName(month)}</th>
       {series.map(({setting, months}) => {
        const {watts, minutes, rides} = months[index];
        return <td key={setting}>{watts === null ? minutes ? 'Too little' : '—' : `${watts} W`}
         {minutes > 0 && <span>{minutes} min, {rides} {rides === 1 ? 'ride' : 'rides'}</span>}</td>;
       })}
      </tr>)}</tbody>
     </table>
    </div>
   </details>
  </> : <MissingData>This needs rides with both a power meter and a heart-rate strap: at least {rule.min_minutes} minutes
   at a similar heart rate, over {rule.min_rides} rides in one month.</MissingData>}
  {notes.length > 0 && <details className="heart-rate-power-table">
   <summary>Rides left out</summary>
   <ul>{notes.map(note => <li key={note}>{note}</li>)}</ul>
  </details>}
  <RuleNote confirmed={data.rule_confirmed}>
   <p>Heart rate follows power late, so each minute’s heart rate is paired with the average power of {rule.window_minutes} minutes:
    that minute and the ones just before it. The first {rule.warmup_minutes} minutes of a ride don’t count, and neither do minutes
    after more than {rule.max_coasting_seconds} seconds of coasting, or after a surge of {rule.surge_seconds} seconds or more
    above {rule.surge_share} times those minutes’ average power.</p>
   <p>A month shows a value once it has {rule.min_minutes} minutes in the band from at least {rule.min_rides} rides, and the line has a
    gap otherwise. A change under {rule.change_pct}% between the first and latest month is called about the same. Indoor and outdoor
    rides are kept apart, because heat and airflow change heart rate.</p>
  </RuleNote>
 </section>;
}
