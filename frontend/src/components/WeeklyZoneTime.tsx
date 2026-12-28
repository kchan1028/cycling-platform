import React, {useEffect, useId, useState} from 'react';
import {Link} from 'react-router-dom';
import {getWeeklyZoneTime, type WeeklyZoneTime as ZoneData, type ZoneMetric, type ZonePeriod, type ZoneSeries} from '../api/trends';
import {TexturePatterns, textureFill, textureSwatch, type Texture, type Textured} from './chartTextures';
import RuleNote from './RuleNote';
import './weeklyIntensity.css';
import {STRAVA_ENABLED} from '../features';

// The ride page's power zone colours, Z1 to Z6, with a texture each so zones never differ by colour alone.
// Zone 3 (tempo) has flat stripes of its own. Heart-rate zones use the same pairs by zone number.
const COLORS = ['#758092', '#8ecbff', '#9cff78', '#ffb84d', '#ff7070', '#d170ff'];
const TEXTURES: Texture[] = ['solid', 'dots', 'flat', 'lines', 'cross', 'upright'];
const WEEK_CHOICES = [12, 16, 20, 24];
const METRIC_NAME: Record<ZoneMetric, string> = {power: 'power', heart_rate: 'heart-rate'};
const LEFT_OUT: Record<string, string> = {
 no_power: 'without power',
 no_ftp: 'with no confirmed FTP for their day',
 old_ftp: 'zoned with an FTP since changed (open the ride to update it)',
 no_heart_rate: 'without heart rate',
 no_zones: 'with no heart-rate zones for their day',
 old_zones: 'zoned with heart-rate zones since changed (open the ride to update it)',
 other_zone_count: 'from days with a different number of heart-rate zones',
 not_analysed: 'not analysed yet',
};

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
export function duration(seconds: number) {
 const hours = seconds / 3600;
 if (hours < 1) return `${Math.round(seconds / 60)} min`;
 return hours >= 10 ? `${Math.round(hours)} h` : `${hours.toFixed(1).replace(/\.0$/, '')} h`;
}
const barLabel = (seconds: number) => {
 const hours = seconds / 3600;
 return hours >= 10 ? String(Math.round(hours)) : hours.toFixed(1).replace(/\.0$/, '');
};
const shortDate = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

function series(zones: string[]): (Textured & {label: string})[] {
 return zones.map((label, index) => ({key: `z${index}`, label, color: COLORS[index % COLORS.length], texture: TEXTURES[index % TEXTURES.length]}));
}

/** "Z1–Z2" for the zones in a polarization band. */
function bandZones(positions: number[]) {
 const first = positions[0] + 1, last = positions[positions.length - 1] + 1;
 return first === last ? `Z${first}` : `Z${first}–Z${last}`;
}

// How many zones the polarization bands expect for a metric (six for power, five for heart rate).
const bandCount = (data: ZoneData, metric: ZoneMetric) => 1 + Math.max(...data.rule.bands[metric].high);
const periodOf = (data: ZoneSeries, weeks: number) => data.periods.find(period => period.weeks === weeks);

// The section's title says what the chosen period shows: the Zone 3 share of power time, or of heart-rate
// time when no ride has zoned power.
export function zoneFinding(data: ZoneData, weeks: number): {title: string; detail: string} {
 const span = `the last ${weeks} weeks`;
 if (!data.rides) return {title: `No rides in the last ${data.weeks.length} weeks`,
  detail: `${STRAVA_ENABLED ? 'Import rides from Strava or upload' : 'Upload'} FIT files on Activities to see your time in each zone.`};
 const metric: ZoneMetric | null = sum(periodOf(data.power, weeks)?.seconds ?? []) ? 'power'
  : sum(periodOf(data.heart_rate, weeks)?.seconds ?? []) ? 'heart_rate' : null;
 if (!metric) return {title: `No zone time in ${span}`,
  detail: 'Rides count once they have power with a confirmed FTP, or heart rate with saved zones.'};
 const period = periodOf(data[metric], weeks)!;
 // Fewer than three heart-rate zones have no Zone 3 to name.
 const title = period.zone3_pct == null ? `${duration(sum(period.seconds))} of ${METRIC_NAME[metric]} zone time over ${span}`
  : `${Math.round(period.zone3_pct)}% of your ${METRIC_NAME[metric]} time in Zone 3 over ${span}`;
 const index = period.polarization;
 const needed = bandCount(data, metric);
 const detail = !index ? (data[metric].zones.length !== needed
   ? `No polarization index: it needs ${needed} heart-rate zones and you have ${data[metric].zones.length}.`
   : `Too little ${METRIC_NAME[metric]} zone time for a polarization index.`)
  : index.polarized ? `Polarized: index ${index.index.toFixed(2)}, above ${data.rule.polarized_index.toFixed(2)}.`
   : `Not polarized: index ${index.index.toFixed(2)}.`;
 return {title, detail};
}

function ZoneChart({data, metric, labels}: {data: ZoneData; metric: ZoneMetric; labels: ReturnType<typeof series>}) {
 const weeks = data[metric].weeks;
 const W = 640, H = 190, LEFT = 34, TOP = 16, BOTTOM = 22;
 const totals = weeks.map(sum);
 const top = Math.max(...totals) / 3600;
 const step = top <= 4 ? 1 : top <= 10 ? 2 : 5;
 const max = Math.max(step * 2, Math.ceil(top / step) * step);
 const plotH = H - TOP - BOTTOM, slot = (W - LEFT) / weeks.length;
 const y = (seconds: number) => TOP + plotH - seconds / 3600 / max * plotH;
 const prefix = `zones${useId().replace(/:/g, '')}`;
 const last = weeks.length - 1;
 return <svg className="intensity-chart zone-chart" viewBox={`0 0 ${W} ${H}`} role="img"
  aria-label={`Hours in each ${METRIC_NAME[metric]} zone, week by week`}>
  <TexturePatterns prefix={prefix} series={labels}/>
  {[0, max / 2, max].map(tick => <g key={tick}>
   <line x1={LEFT} x2={W} y1={y(tick * 3600)} y2={y(tick * 3600)} className="intensity-grid"/>
   <text x={LEFT - 4} y={y(tick * 3600) + 3} textAnchor="end" className="intensity-axis">{tick} h</text>
  </g>)}
  {weeks.map((seconds, index) => {
   const x = LEFT + index * slot + slot * 0.15, width = slot * 0.7;
   const start = data.weeks[index];
   const name = index === last ? 'This week' : `Week of ${shortDate(start)}`;
   const parts = labels.flatMap((zone, position) => seconds[position] > 0 ? [`${zone.label} ${duration(seconds[position])}`] : []);
   const summary = `${name}: ${totals[index] ? duration(totals[index]) : 'no zone time'}${parts.length ? `, ${parts.join(', ')}` : ''}`;
   let base = 0;
   return <g key={start} className="intensity-week" tabIndex={0} aria-label={summary}>
    <title>{summary}</title>
    <rect x={LEFT + index * slot} y={TOP} width={slot} height={plotH} className="intensity-hit"/>
    {labels.map((zone, position) => {
     const value = seconds[position];
     if (!value) return null;
     const upper = y(base + value), height = y(base) - upper;
     base += value;
     return <rect key={zone.key} x={x} y={upper} width={width} height={Math.max(height - 1, 1)} rx={1.5} fill={textureFill(prefix, zone)}/>;
    })}
    {/* Every bar carries its total in hours. */}
    <text x={x + width / 2} y={y(totals[index]) - 4} textAnchor="middle" className="intensity-axis zone-total">{barLabel(totals[index])}</text>
    {(index === last || (index % 4 === 0 && last - index > 2)) && <text x={index === last ? W : x + width / 2} y={H - 6}
     textAnchor={index === last ? 'end' : 'middle'}
     className={index === last ? 'intensity-axis intensity-current' : 'intensity-axis'}>{index === last ? 'This wk' : shortDate(start)}</text>}
   </g>;
  })}
 </svg>;
}

function Distribution({data, period, labels, metric}: {data: ZoneData; period: ZonePeriod; labels: ReturnType<typeof series>; metric: ZoneMetric}) {
 const bands = data.rule.bands;
 const index = period.polarization;
 return <div className="zone-distribution">
  <ul aria-label={`Share of ${METRIC_NAME[metric]} time in each zone over the last ${period.weeks} weeks`}>
   {labels.map((zone, position) => <li key={zone.key}>
    <span className="zone-name">{zone.label}</span>
    <span className="zone-track" aria-hidden="true"><span style={{...textureSwatch(zone), width: `${period.pct[position] ?? 0}%`}}/></span>
    <span className="zone-value">{Math.round(period.pct[position] ?? 0)}% · {duration(period.seconds[position])}</span>
   </li>)}
  </ul>
  <p className="intensity-detail">
   {/* Zone 3 is tempo on the power scale and Strava's five heart-rate zones; on other heart-rate scales it is just the third zone. */}
   {period.zone3_pct != null && <>Zone 3{labels.length === bandCount(data, metric) ? ' (tempo)' : ''}: {Math.round(period.zone3_pct)}% of zoned time.{' '}</>}
   {index ? <>Polarization index {index.index.toFixed(2)}, {index.polarized ? 'polarized' : 'not polarized'}: {Math.round(index.low_pct)}% low
    ({bandZones(bands[metric].low)}), {Math.round(index.middle_pct)}% middle ({bandZones(bands[metric].middle)}), {Math.round(index.high_pct)}% high
    ({bandZones(bands[metric].high)}).</>
    : labels.length !== 1 + Math.max(...bands[metric].high) ? `No polarization index: it needs ${1 + Math.max(...bands[metric].high)} heart-rate zones and you have ${labels.length}.`
     : 'No polarization index: too little zoned time in this period.'}
  </p>
 </div>;
}

function ZoneSection({data, metric, weeks}: {data: ZoneData; metric: ZoneMetric; weeks: number}) {
 const zoneData = data[metric];
 const labels = series(zoneData.zones);
 const period = periodOf(zoneData, weeks);
 const heading = metric === 'power' ? 'Power zones' : 'Heart-rate zones';
 const leftOut = Object.entries(zoneData.left_out).filter(([, count]) => count > 0)
  .map(([reason, count]) => `${count} ${LEFT_OUT[reason] ?? reason.replace(/_/g, ' ')}`);
 const id = `zone-time-${metric}`;
 return <section className="zone-section" aria-labelledby={id}>
  <h3 id={id}>{heading}</h3>
  <p className="intensity-detail">{plural(zoneData.rides, 'ride')} counted{leftOut.length ? `. Left out: ${leftOut.join(', ')}.` : '.'}</p>
  {labels.length === 0 ? <p className="intensity-detail">No heart-rate zones are saved, so heart-rate time can’t be zoned. <Link to="/profile">Add your threshold heart rate in Profile</Link>.</p> : <>
   <ul className="intensity-legend" aria-label={`${heading} legend`}>
    {labels.map(zone => <li key={zone.key}><span style={textureSwatch(zone)} aria-hidden="true"/>{zone.label}</li>)}
   </ul>
   <ZoneChart data={data} metric={metric} labels={labels}/>
   {period && sum(period.seconds) > 0 && <Distribution data={data} period={period} labels={labels} metric={metric}/>}
   <details className="intensity-table">
    <summary>Show the numbers</summary>
    <table>
     <caption>Time in each {METRIC_NAME[metric]} zone by week</caption>
     <thead><tr><th scope="col">Week</th>{labels.map(zone => <th key={zone.key} scope="col">{zone.label.split(' ')[0]}</th>)}<th scope="col">Total</th></tr></thead>
     <tbody>{zoneData.weeks.map((seconds, index) => ({seconds, index})).reverse().map(({seconds, index}) => <tr key={data.weeks[index]}>
      <th scope="row">{index === zoneData.weeks.length - 1 ? 'This week' : shortDate(data.weeks[index])}</th>
      {seconds.map((value, position) => <td key={position}>{duration(value)}</td>)}
      <td>{duration(sum(seconds))}</td>
     </tr>)}</tbody>
    </table>
   </details>
  </>}
 </section>;
}

// Weekly time in each power and heart-rate zone over 12 to 24 weeks, with the zone distribution, Zone 3 share
// and polarization index for a chosen period.
export default function WeeklyZoneTime({className = ''}: {className?: string}) {
 const [weeks, setWeeks] = useState(12);
 const [period, setPeriod] = useState(4);
 const [data, setData] = useState<ZoneData | null>(null);
 const [error, setError] = useState('');
 useEffect(() => {
  const controller = new AbortController();
  // A new range clears the old chart, so weeks from the previous range are never shown under the new choice.
  setError('');
  setData(null);
  getWeeklyZoneTime(weeks, controller.signal).then(result => {
   if (!Array.isArray(result?.weeks) || !result.power || !result.heart_rate) throw new Error('Time in each zone isn’t available right now.');
   setData(result);
  }).catch(err => { if (!controller.signal.aborted) setError(err.message); });
  return () => controller.abort();
 }, [weeks]);

 const weekChoice = <label>Weeks shown <select value={weeks} onChange={event => setWeeks(Number(event.target.value))}>
  {WEEK_CHOICES.map(choice => <option key={choice} value={choice}>{choice} weeks</option>)}
 </select></label>;
 // The range stays choosable after a failed load, so the rider can try again without reloading.
 if (error) return <section className={`weekly-intensity ${className}`} aria-labelledby="zone-time-title">
  <h2 id="zone-time-title">Time in each zone</h2><p className="intensity-detail" role="status">{error}</p>
  <div className="zone-controls">{weekChoice}</div>
 </section>;
 if (!data) return <section className={`weekly-intensity ${className}`} aria-busy="true">
  <p className="intensity-detail">Loading time in each zone…</p></section>;

 const periods = data.power.periods.map(entry => entry.weeks);
 const chosen = periods.includes(period) ? period : periods[periods.length - 1];
 const {title, detail} = zoneFinding(data, chosen);
 const example = (['power', 'heart_rate'] as ZoneMetric[]).map(metric => ({metric, period: periodOf(data[metric], chosen)}))
  .find(entry => entry.period?.polarization);
 return <section className={`weekly-intensity ${className}`} aria-labelledby="zone-time-title">
  <h2 id="zone-time-title">{title}</h2>
  <p className="intensity-detail">{detail}</p>
  <div className="zone-controls">
   {weekChoice}
   <div role="group" aria-label="Zone split period">
    {periods.map(length => <button key={length} type="button" aria-pressed={length === chosen} onClick={() => setPeriod(length)}>
     Last {length} weeks</button>)}
   </div>
  </div>
  {data.rides > 0 && <>
   <ZoneSection data={data} metric="power" weeks={chosen}/>
   <ZoneSection data={data} metric="heart_rate" weeks={chosen}/>
  </>}
  <RuleNote confirmed={data.rule_confirmed}>
   <p>Zones are grouped into three bands. Power: low {bandZones(data.rule.bands.power.low)}, middle {bandZones(data.rule.bands.power.middle)},
    high {bandZones(data.rule.bands.power.high)}. Heart rate: low {bandZones(data.rule.bands.heart_rate.low)},
    middle {bandZones(data.rule.bands.heart_rate.middle)}, high {bandZones(data.rule.bands.heart_rate.high)}.</p>
   <p>Polarization index = log10(low share ÷ middle share × high share × 100).
    {example?.period?.polarization && <> Over the last {chosen} weeks your {METRIC_NAME[example.metric]} time was {example.period.polarization.low_pct}% low,
     {' '}{example.period.polarization.middle_pct}% middle and {example.period.polarization.high_pct}% high, so the index is {example.period.polarization.index.toFixed(2)}.</>}
   </p>
   <p>Above {data.rule.polarized_index.toFixed(2)}, with more low than high time and more high than middle, counts as polarized.
    A middle share of 0 counts as {data.rule.middle_floor * 100}%, no high time gives 0, and a period needs {data.rule.min_hours} h of zoned time.
    Each ride uses the FTP and heart-rate zones in force on its day.</p>
  </RuleNote>
 </section>;
}
