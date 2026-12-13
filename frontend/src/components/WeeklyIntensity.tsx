import React, {useEffect, useId, useState} from 'react';
import {getWeeklyIntensity, type IntensityLevel, type IntensityWeek} from '../api/trends';
import './weeklyIntensity.css';

// Validated for the dark panel (#121823): lightness band, chroma, colour-blind and normal-vision separation, 3:1 contrast.
const LEVELS: {key: IntensityLevel | 'unknown'; label: string; color: string}[] = [
 {key: 'easy', label: 'Easy', color: '#00a888'},
 {key: 'moderate', label: 'Moderate', color: '#d28e05'},
 {key: 'hard', label: 'Hard', color: '#e24d8b'},
 {key: 'unknown', label: 'Not rated', color: '#5b6676'},
];
const PLANNED_LEVELS = LEVELS.slice(0, 3);
// Each level has its own texture as well as its colour (easy solid, moderate striped, hard
// cross-hatched, not rated dotted), so the segments never differ by colour alone.
type Texture = 'solid' | 'lines' | 'cross' | 'dots';
const TEXTURE: Record<string, Texture> = {easy: 'solid', moderate: 'lines', hard: 'cross', unknown: 'dots'};
const INK = '#0d131c';

function Patterns({prefix}: {prefix: string}) {
 return <defs>{LEVELS.filter(level => TEXTURE[level.key] !== 'solid').map(level => {
  const texture = TEXTURE[level.key];
  return <pattern key={level.key} id={`${prefix}-${level.key}`} width={6} height={6} patternUnits="userSpaceOnUse"
   patternTransform={texture === 'dots' ? undefined : 'rotate(45)'}>
   <rect width={6} height={6} fill={level.color}/>
   {texture === 'dots' ? <circle cx={3} cy={3} r={1.3} fill={INK}/> : <line x1={0} y1={0} x2={0} y2={6} stroke={INK} strokeWidth={2}/>}
   {texture === 'cross' && <line x1={0} y1={3} x2={6} y2={3} stroke={INK} strokeWidth={2}/>}
  </pattern>;
 })}</defs>;
}

const fill = (prefix: string, level: typeof LEVELS[number]) =>
 TEXTURE[level.key] === 'solid' ? level.color : `url(#${prefix}-${level.key})`;

/** The legend swatch in the same texture as the bars. */
function swatch(level: typeof LEVELS[number]): React.CSSProperties {
 const texture = TEXTURE[level.key];
 const stripes = (angle: number) => `repeating-linear-gradient(${angle}deg, ${level.color} 0 3px, ${INK} 3px 4.5px)`;
 if (texture === 'lines') return {background: stripes(45)};
 if (texture === 'cross') return {background: `${stripes(45)}, ${stripes(-45)}`, backgroundBlendMode: 'darken'};
 if (texture === 'dots') return {background: `radial-gradient(${INK} 1.2px, transparent 1.4px) 0 0 / 4px 4px, ${level.color}`};
 return {background: level.color};
}
const W = 360, H = 170, LEFT = 30, BOTTOM = 22, TOP = 8;

const total = (values: Record<string, number>) => Object.values(values).reduce((sum, value) => sum + value, 0);
const hours = (value: number) => value >= 10 ? `${Math.round(value)} h` : `${value.toFixed(1).replace(/\.0$/, '')} h`;
const shortDate = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});

// The chart's title states what the weeks show, not what kind of chart it is.
export function intensityFinding(weeks: IntensityWeek[]): {title: string; detail: string} {
 // The last week is the current one, still in progress, so the comparison uses complete weeks.
 const complete = weeks.slice(0, -1);
 const recent = complete.slice(-4), before = complete.slice(-8, -4);
 const ridden = (list: IntensityWeek[]) => list.reduce((sum, week) => sum + total(week.ridden), 0);
 if (!ridden(weeks)) return {title: 'No rides in the last 12 weeks', detail: 'Import rides from Strava or upload FIT files on Activities to see your riding by intensity.'};
 if (!ridden(recent)) return {title: 'No rides in the last 4 complete weeks', detail: 'Earlier weeks are in the chart below.'};
 const perWeek = ridden(recent) / Math.max(recent.length, 1);
 const sum = (level: IntensityLevel) => recent.reduce((total, week) => total + week.ridden[level], 0);
 // The hard share counts only rides that could be rated.
 const rated = sum('easy') + sum('moderate') + sum('hard');
 const lead = `${hours(perWeek)} a week over the last 4 weeks`;
 const share = rated ? Math.round(sum('hard') / rated * 100) : 0;
 // Name the base whenever some riding couldn't be rated, so 1 hard hour beside 7 unrated never reads as all hard.
 const title = !rated ? `${lead}, none of it rated by intensity`
  : rated < ridden(recent) - 0.01 ? `${lead}, ${share}% of rated riding hard` : `${lead}, ${share}% of it hard`;
 if (before.length < 4 || !ridden(before)) return {title, detail: 'Your weeks before that have no rides to compare with.'};
 const change = perWeek - ridden(before) / 4;
 const detail = Math.abs(change) < 0.25 ? 'About the same as the 4 weeks before.'
  : `${change > 0 ? 'Up' : 'Down'} ${hours(Math.abs(change))} a week from the 4 weeks before.`;
 return {title, detail};
}

function niceMax(value: number) {
 const step = value <= 4 ? 1 : value <= 10 ? 2 : 5;
 return Math.max(step * 2, Math.ceil(value / step) * step);
}

export function IntensityChart({weeks, current, currentLabel}: {weeks: IntensityWeek[]; current: string; currentLabel: string}) {
 const max = niceMax(Math.max(...weeks.map(week => Math.max(total(week.ridden), total(week.planned)))));
 const plotH = H - TOP - BOTTOM, slot = (W - LEFT) / weeks.length;
 const y = (value: number) => TOP + plotH - value / max * plotH;
 const currentIndex = weeks.findIndex(week => week.week_start === current);
 const prefix = `intensity${useId().replace(/:/g, '')}`;
 return <svg className="intensity-chart" viewBox={`0 0 ${W} ${H}`} role="img"
  aria-label="Hours ridden each week by intensity, with planned hours outlined beside each week">
  <Patterns prefix={prefix}/>
  {[0, max / 2, max].map(tick => <g key={tick}>
   <line x1={LEFT} x2={W} y1={y(tick)} y2={y(tick)} className="intensity-grid"/>
   <text x={LEFT - 4} y={y(tick) + 3} textAnchor="end" className="intensity-axis">{tick} h</text>
  </g>)}
  {weeks.map((week, index) => {
   const x = LEFT + index * slot + 2;
   let base = 0;
   const plannedHours = total(week.planned);
   const isCurrent = week.week_start === current;
   const isLast = isCurrent && index === weeks.length - 1;
   const split = (values: Record<string, number>, levels: typeof LEVELS) =>
    levels.filter(level => values[level.key] > 0).map(level => `, ${level.label.toLowerCase()} ${hours(values[level.key])}`).join('');
   const summary = `${isCurrent ? currentLabel : `Week of ${shortDate(week.week_start)}`}: ${hours(total(week.ridden))} ridden` +
    split(week.ridden, LEVELS) + (plannedHours ? `; ${hours(plannedHours)} planned${split(week.planned, PLANNED_LEVELS)}` : '');
   let plannedBase = 0;
   return <g key={week.week_start} className="intensity-week" tabIndex={0} aria-label={summary}>
    <title>{summary}</title>
    <rect x={x - 2} y={TOP} width={slot} height={plotH} className="intensity-hit"/>
    {LEVELS.map(level => {
     const value = week.ridden[level.key];
     if (!value) return null;
     const top = y(base + value), height = y(base) - top;
     base += value;
     return <rect key={level.key} x={x} y={top} width={slot * 0.45} height={Math.max(height - 2, 1)} rx={2} fill={fill(prefix, level)}/>;
    })}
    {/* Planned: the same intensity colours, paler and outlined, stacked in the same order beside the ridden bar. */}
    {PLANNED_LEVELS.map(level => {
     const value = week.planned[level.key as IntensityLevel];
     if (!value) return null;
     const top = y(plannedBase + value), height = y(plannedBase) - top;
     plannedBase += value;
     return <rect key={level.key} x={x + slot * 0.45 + 2} y={top} width={slot * 0.3} height={Math.max(height - 2, 1)} rx={2}
      fill={fill(prefix, level)} fillOpacity={0.3} stroke={level.color} strokeWidth={1} className="intensity-planned"/>;
    })}
    {/* The page's week is labelled under its own bar (the last one right-aligned to fit), and
       a regular label next to it is dropped so the two never overlap. */}
    {(isCurrent || (index % 3 === 0 && (currentIndex < 0 || Math.abs(index - currentIndex) > 1))) && <text x={isLast ? W : x + slot * 0.4} y={H - 6}
     textAnchor={isLast ? 'end' : 'middle'}
     className={isCurrent ? 'intensity-axis intensity-current' : 'intensity-axis'}>{isCurrent && currentLabel === 'This week' ? 'This wk' : shortDate(week.week_start)}</text>}
   </g>;
  })}
 </svg>;
}

// Twelve weeks of easy, moderate and hard riding beside the hours planned at each level.
// `refresh` changes when the page's plan changes (an edit, a rebuild), so planned hours reload with it.
// `week` is the Monday of the week the page is showing; without it, the rider's current week.
export default function WeeklyIntensity({className = '', refresh, week}: {className?: string; refresh?: unknown; week?: string}) {
 const [data, setData] = useState<{today: string; weeks: IntensityWeek[]} | null>(null);
 const [error, setError] = useState('');
 useEffect(() => {
  const controller = new AbortController();
  setError('');
  getWeeklyIntensity(controller.signal).then(result => {
   if (!Array.isArray(result?.weeks) || !result.weeks.length) throw new Error('Riding by intensity isn’t available right now.');
   setData(result);
  }).catch(err => { if (!controller.signal.aborted) setError(err.message); });
  return () => controller.abort();
 }, [refresh]);

 if (error) return <section className={`weekly-intensity ${className}`} aria-labelledby="weekly-intensity-title">
  {/* Plain text, not an alert: this chart failing shouldn't interrupt the rest of the page. */}
  <h2 id="weekly-intensity-title">Riding by intensity</h2><p className="intensity-detail">{error}</p>
 </section>;
 if (!data) return <section className={`weekly-intensity ${className}`} aria-busy="true">
  <p className="intensity-detail">Loading riding by intensity…</p></section>;

 const {title, detail} = intensityFinding(data.weeks);
 // A page week outside the 12 shown (next week, or long ago) highlights nothing rather than another week.
 const current = week ? data.weeks.find(entry => entry.week_start === week) : data.weeks[data.weeks.length - 1];
 const currentLabel = current && week && week !== data.weeks[data.weeks.length - 1].week_start ? `Week of ${shortDate(current.week_start)}` : 'This week';
 const unrated = data.weeks.some(week => week.ridden.unknown > 0);
 return <section className={`weekly-intensity ${className}`} aria-labelledby="weekly-intensity-title">
  <h2 id="weekly-intensity-title">{title}</h2>
  <p className="intensity-detail">{detail}{current && total(current.planned) > 0 &&
   ` ${currentLabel}: ${hours(total(current.ridden))} of ${hours(total(current.planned))} planned.`}</p>
  <ul className="intensity-legend" aria-label="Legend">
   {LEVELS.map(level => <li key={level.key}><span style={swatch(level)} aria-hidden="true"/>{level.label}</li>)}
   <li><span className="intensity-legend-planned" aria-hidden="true"/>Planned (paler bar beside each week)</li>
  </ul>
  <IntensityChart weeks={data.weeks} current={current?.week_start ?? ''} currentLabel={currentLabel}/>
  {unrated && <p className="intensity-detail">Not rated: rides without Strava relative effort, heart rate or power, or with no FTP or heart-rate zones to compare against.</p>}
  <details className="intensity-table">
   <summary>Show the numbers</summary>
   <table>
    <caption>Hours ridden, then planned, at each intensity</caption>
    <thead><tr><th scope="col">Week</th>{LEVELS.map(level => <th key={level.key} scope="col">{level.label}</th>)}</tr></thead>
    <tbody>{[...data.weeks].reverse().map(week => <tr key={week.week_start}>
     <th scope="row">{week.week_start === current?.week_start ? currentLabel : shortDate(week.week_start)}</th>
     {LEVELS.map(level => {
      const planned = level.key === 'unknown' ? 0 : week.planned[level.key];
      return <td key={level.key}>{hours(week.ridden[level.key])}{planned > 0 && <span className="intensity-of"> of {hours(planned)}</span>}</td>;
     })}
    </tr>)}</tbody>
   </table>
  </details>
 </section>;
}
