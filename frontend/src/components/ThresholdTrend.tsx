import ChartHeading from './ChartHeading';
import {parseDateKey} from '../utils/calendarDates';
import {GOAL_ON_CHART, gapReason, gapSummary, kilojoules, monthName, shortDate, thresholdFinding, wkgSentence}
 from '../utils/thresholdTrend';
import type {ThresholdTrend as Trend, TrendMonth} from '../utils/thresholdTrend';

// Drawn about as wide as a phone's panel (300 units) so its text stays near its set size there; it scales up on wider screens.
const WIDTH = 300;
const LEFT = 30;
const RIGHT = WIDTH - 66;
const MARKER_BAND = 16;
const PANEL_HEIGHT = 84;
const PANEL_GAP = 24;
const DAY_MS = 86_400_000;
// A race or goal date further ahead than this is described below the chart, not drawn on it.
const AHEAD_DAYS = 183;

const COLORS = {cp: '#8ecbff', ftp: '#ffb84d', wkg: '#9cff78', wPrime: '#e0a3ff', race: '#ff8f8f', goal: '#ffe680'};
const STROKES = {cp: undefined, ftp: '7 4', wkg: '2 3', wPrime: '9 3 2 3'};

const day = (date: string) => parseDateKey(date).getTime() / DAY_MS;

interface Series { key: keyof typeof STROKES; label: (value: number) => string; points: [number, number | null][]; step?: boolean }
interface Panel { title: string; series: Series[]; goal?: number; gaps: boolean }

function scale(values: number[]) {
 const low = Math.min(...values), high = Math.max(...values);
 const pad = Math.max((high - low) * 0.15, high * 0.03, 0.05);
 return {low: low - pad, high: high + pad};
}

const GOAL_LABELS: Record<string, string> = {ftp: 'FTP', cp: 'Critical power', wkg: 'W/kg'};
const goalValue = (metric: string, target: number) => metric === 'wkg' ? target.toFixed(2) : `${Math.round(target)} W`;

export default function ThresholdTrend({trend, isCoach}: {trend: Trend; isCoach: boolean}) {
 const months = trend.months;
 if (!months.length) return null;
 const today = day(months[months.length - 1].date);
 const start = day(months[0].date);
 const ahead = (date: string) => day(date) >= start && day(date) <= today + AHEAD_DAYS;
 const race = trend.a_race && ahead(trend.a_race.date) ? trend.a_race : null;
 const goal = trend.goal && ahead(trend.goal.target_date) ? trend.goal : null;
 const endDate = [months[months.length - 1].date, race?.date, goal?.target_date]
  .filter((date): date is string => Boolean(date)).sort().pop()!;
 const end = day(endDate);
 const x = (value: number) => LEFT + (value - start) / Math.max(1, end - start) * (RIGHT - LEFT);
 const spacing = (RIGHT - LEFT) / Math.max(1, months.length - 1) * (today - start) / Math.max(1, end - start);

 const at = (field: keyof TrendMonth) => months.map(month => [day(month.date), month[field] as number | null] as [number, number | null]);
 // FTP holds its value between changes, so it steps at each change date.
 const ftpPoints: [number, number | null][] = [];
 months.forEach((month, index) => {
  const previous = months[index - 1];
  for (const change of trend.ftp_changes) {
   if (previous && change.date > previous.date && change.date <= month.date) {
    ftpPoints.push([day(change.date), change.from], [day(change.date), change.to]);
   }
  }
  ftpPoints.push([day(month.date), month.ftp]);
 });
 const goalPanel = goal ? GOAL_ON_CHART[goal.metric] : undefined;
 const panels: Panel[] = [
  {title: 'Watts', gaps: true, goal: goalPanel === 'watts' ? goal!.target : undefined, series: [
   {key: 'cp', label: value => `CP ${Math.round(value)}`, points: at('cp_watts')},
   {key: 'ftp', label: value => `FTP ${Math.round(value)}`, points: ftpPoints, step: true},
  ]},
  {title: 'W/kg (FTP over weight)', gaps: false, goal: goalPanel === 'wkg' ? goal!.target : undefined, series: [
   {key: 'wkg', label: value => `${value.toFixed(2)} W/kg`, points: at('wkg')},
  ]},
  {title: 'W′ (kJ above critical power)', gaps: true, series: [
   {key: 'wPrime', label: value => `W′ ${kilojoules(value)} kJ`,
    points: months.map(month => [day(month.date), month.w_prime_joules])},
  ]},
 ];
 const height = MARKER_BAND + panels.length * (PANEL_HEIGHT + PANEL_GAP) + 4;
 const markers = [
  race && {x: x(day(race.date)), color: COLORS.race, label: 'A race'},
  goal && {x: x(day(goal.target_date)), color: COLORS.goal, label: 'Goal'},
 ].filter(Boolean) as {x: number; color: string; label: string; hidden?: boolean}[];
 // Two markers close together share one label.
 if (markers.length === 2 && Math.abs(markers[0].x - markers[1].x) < 44) {
  markers[0].label = 'A race, goal';
  markers[1].hidden = true;
 }

 // Months in a row without a fit share one hatched, labelled band.
 const gapRuns: TrendMonth[][] = [];
 months.forEach((month, index) => {
  if (!gapReason(month)) return;
  if (index && gapReason(months[index - 1])) gapRuns[gapRuns.length - 1].push(month);
  else gapRuns.push([month]);
 });
 const gaps = gapSummary(months);
 const wkg = wkgSentence(trend.wkg_change);
 const noSettings = months.every(month => month.ftp === null);
 // With a race or goal ahead, a dotted line marks today and the axis ends on the latest date.
 const todayX = x(today);
 const xLabels = [
  {at: x(start), text: monthName(months[0].date).slice(0, 3), anchor: 'start'},
  {at: end > today ? todayX : RIGHT, text: 'Today', anchor: end > today ? 'middle' : 'end'},
  ...(end > today && RIGHT - todayX >= 56 ? [{at: RIGHT, text: shortDate(endDate), anchor: 'end'}] : []),
 ];

 return <section className="training-analysis-panel threshold-trend" aria-label="Threshold and capacity over the season">
  <ChartHeading kind="Threshold and capacity, last 12 months" finding={thresholdFinding(trend)}/>
  <ul className="threshold-trend-key" aria-label="Lines">
   <li><svg aria-hidden="true" width="22" height="6"><line x1="0" y1="3" x2="22" y2="3" stroke={COLORS.cp} strokeWidth="2.5"/></svg>Critical power</li>
   <li><svg aria-hidden="true" width="22" height="6"><line x1="0" y1="3" x2="22" y2="3" stroke={COLORS.ftp} strokeWidth="2.5" strokeDasharray={STROKES.ftp}/></svg>FTP as set</li>
   <li><svg aria-hidden="true" width="22" height="6"><line x1="0" y1="3" x2="22" y2="3" stroke={COLORS.wkg} strokeWidth="2.5" strokeDasharray={STROKES.wkg}/></svg>W/kg</li>
   <li><svg aria-hidden="true" width="22" height="6"><line x1="0" y1="3" x2="22" y2="3" stroke={COLORS.wPrime} strokeWidth="2.5" strokeDasharray={STROKES.wPrime}/></svg>W′</li>
  </ul>
  <svg className="threshold-trend-chart" viewBox={`0 0 ${WIDTH} ${height + 16}`} aria-hidden="true" data-testid="threshold-trend-chart">
   <defs>
    <pattern id="threshold-gap" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
     <line x1="0" y1="0" x2="0" y2="5" stroke="#3a4760" strokeWidth="2"/>
    </pattern>
   </defs>
   {markers.map(marker => <g key={marker.color}>
    <line x1={marker.x} x2={marker.x} y1={MARKER_BAND - 2} y2={height} stroke={marker.color} strokeDasharray="3 3"/>
    {!marker.hidden && <text x={marker.x} y={10} fill={marker.color} fontSize="10"
     textAnchor={marker.x > RIGHT - 24 ? 'end' : 'middle'}>{marker.label}</text>}
   </g>)}
   {panels.map((panel, panelIndex) => {
    const top = MARKER_BAND + panelIndex * (PANEL_HEIGHT + PANEL_GAP) + PANEL_GAP - 8;
    const bottom = top + PANEL_HEIGHT - 16;
    const values = panel.series.flatMap(series => series.points.map(point => point[1]))
     .concat(panel.goal ?? null).filter((value): value is number => value !== null);
    const {low, high} = values.length ? scale(values) : {low: 0, high: 1};
    const y = (value: number) => bottom - (value - low) / (high - low) * (bottom - top);
    const format = (value: number) => panel.series[0].key === 'wkg' ? value.toFixed(1)
     : panel.series[0].key === 'wPrime' ? kilojoules(value) : String(Math.round(value));
    // End labels sit beside each line's last value, nudged apart when they would overlap.
    const ends = panel.series.map(series => {
     const last = [...series.points].reverse().find(point => point[1] !== null);
     if (!last) return null;
     // A value older than today's says which month it's from.
     const from = last[0] < today ? months.find(month => day(month.date) === last[0]) : undefined;
     return {series, value: last[1]!, y: y(last[1]!), month: from && monthName(from.date).slice(0, 3)};
    }).filter(Boolean) as {series: Series; value: number; y: number; month?: string}[];
    ends.sort((a, b) => a.y - b.y).forEach((label, index) => {
     const room = ends[index - 1]?.month ? 23 : 12;   // a label with its month takes two lines
     if (index && label.y - ends[index - 1].y < room) label.y = ends[index - 1].y + room;
    });
    return <g key={panel.title}>
     <text x={LEFT} y={top - 6} fill="#bdc8d7" fontSize="11">{panel.title}</text>
     <line x1={LEFT} x2={RIGHT} y1={bottom} y2={bottom} stroke="#293446"/>
     <line x1={LEFT} x2={RIGHT} y1={top} y2={top} stroke="#1e2736"/>
     {values.length > 0 && <>
      <text x={LEFT - 4} y={top + 4} fill="#8d9bb0" fontSize="10" textAnchor="end">{format(high)}</text>
      <text x={LEFT - 4} y={bottom} fill="#8d9bb0" fontSize="10" textAnchor="end">{format(low)}</text>
     </>}
     {panel.gaps && gapRuns.map(run => {
      // A band reaches halfway to its neighbours, so it never covers a month that has a fit (today can be a day
      // after the last month end).
      const first = months.indexOf(run[0]), last = months.indexOf(run[run.length - 1]);
      const position = (index: number) => x(day(months[index].date));
      const from = first ? (position(first - 1) + position(first)) / 2 : Math.max(LEFT, position(first) - spacing / 2);
      const to = last < months.length - 1 ? (position(last) + position(last + 1)) / 2 : Math.min(RIGHT, position(last) + spacing / 2);
      const middle = (from + to) / 2, centre = (top + bottom) / 2;
      return <g key={run[0].date} data-gap={run.map(month => month.date).join(' ')}>
       <rect x={from} y={top} width={to - from} height={bottom - top} fill="url(#threshold-gap)"/>
       {/* Stacked when one month is too narrow for the words side by side. */}
       <text x={middle} y={centre} fill="#d6deea" fontSize="10" textAnchor="middle" paintOrder="stroke" stroke="#121823" strokeWidth="3">
        {to - from >= 34 ? <tspan x={middle} dy="4">no fit</tspan> : <><tspan x={middle} dy="-2">no</tspan><tspan x={middle} dy="11">fit</tspan></>}
       </text>
      </g>;
     })}
     {/* A hatched panel already says why it's empty. */}
     {!values.length && !(panel.gaps && gapRuns.length) && <text x={(LEFT + RIGHT) / 2} y={(top + bottom) / 2 + 4} fill="#8d9bb0" fontSize="11" textAnchor="middle">No values yet</text>}
     {panel.series.map(series => {
      const runs: [number, number][][] = [[]];
      series.points.forEach(([when, value]) => {
       if (value === null) { if (runs[runs.length - 1].length) runs.push([]); return; }
       runs[runs.length - 1].push([x(when), y(value)]);
      });
      return <g key={series.key} data-series={series.key}>
       {runs.filter(run => run.length).map((run, index) => <polyline key={index} fill="none" stroke={COLORS[series.key]}
        strokeWidth="2.2" strokeDasharray={STROKES[series.key]} points={run.map(point => point.join(',')).join(' ')}/>)}
       {/* A stepped line shows no points, except a lone value that would otherwise be invisible. */}
       {runs.filter(run => !series.step || run.length === 1).flat().map(([px, py], index) =>
        <circle key={index} cx={px} cy={py} r="2.6" fill={COLORS[series.key]}/>)}
      </g>;
     })}
     {panelIndex === 0 && trend.ftp_changes.map(change => {
      const px = x(day(change.date));
      return <path key={change.date} d={`M${px},${y(change.to) - 5} l4,5 l-4,5 l-4,-5 z`} fill={COLORS.ftp} data-ftp-change={change.date}/>;
     })}
     {panel.goal !== undefined && goal && <g data-goal="true">
      <circle cx={x(day(goal.target_date))} cy={y(panel.goal)} r="5" fill="none" stroke={COLORS.goal} strokeWidth="2"/>
      <circle cx={x(day(goal.target_date))} cy={y(panel.goal)} r="1.5" fill={COLORS.goal}/>
     </g>}
     {ends.map(label => <text key={label.series.key} x={RIGHT + 5} y={label.y + 4} fill={COLORS[label.series.key]}
      fontSize="11" fontWeight="700">{label.series.label(label.value)}
      {label.month && <tspan x={RIGHT + 5} dy="11" fontSize="10" fontWeight="400">in {label.month}</tspan>}</text>)}
    </g>;
   })}
   {xLabels.map(label => <text key={label.text} x={label.at} y={height + 12} fill="#bdc8d7" fontSize="11"
    textAnchor={label.anchor as 'start' | 'middle' | 'end'}>{label.text}</text>)}
   {end > today && <line x1={todayX} x2={todayX} y1={MARKER_BAND} y2={height} stroke="#536279" strokeDasharray="1 3"/>}
  </svg>
  <ul className="threshold-trend-notes">
   {wkg && <li>{wkg}</li>}
   {noSettings && <li>FTP and W/kg show once {isCoach ? 'the athlete’s' : 'your'} FTP and weight are confirmed in Profile.</li>}
   {trend.ftp_changes.length > 0 && <li>FTP changes (diamonds): {trend.ftp_changes.map(change =>
    `${shortDate(change.date)}, ${change.from} to ${change.to} W`).join('; ')}.</li>}
   {gaps && <li>No reliable critical power fit (hatched): {gaps}.</li>}
   {trend.a_race && <li>Next A race{trend.a_race.title ? `, ${trend.a_race.title}` : ''}: {shortDate(trend.a_race.date)}{race ? '' : ' (beyond this chart)'}.</li>}
   {trend.goal && <li>{GOAL_ON_CHART[trend.goal.metric] && goal
    ? `Goal (ringed): ${GOAL_LABELS[trend.goal.metric]} ${goalValue(trend.goal.metric, trend.goal.target)} by ${shortDate(trend.goal.target_date)}.`
    : `Goal date ${shortDate(trend.goal.target_date)}${goal ? '' : ' (beyond this chart)'}; ${GOAL_ON_CHART[trend.goal.metric] ? 'its target' : 'its best-power target'} is on the goal card.`}</li>}
  </ul>
  <p>Critical power and W′ come from each month’s accepted critical power test or the best efforts of the 90 days before it. FTP is the FTP that was set, not an estimate.</p>
  <details>
   <summary>Values by month</summary>
   <table>
    <thead><tr><th scope="col">Month</th><th scope="col">Critical power</th><th scope="col">W′</th><th scope="col">FTP</th><th scope="col">W/kg</th></tr></thead>
    <tbody>{[...months].reverse().map((month, index) => <tr key={month.date}>
     <th scope="row">{index === 0 ? 'Today' : monthName(month.date).slice(0, 3)}</th>
     <td>{month.cp_watts === null ? `No fit: ${gapReason(month)}` : `${Math.round(month.cp_watts)} W${month.status === 'tested' ? ' (test)' : ''}`}</td>
     <td>{month.w_prime_joules === null ? '—' : `${kilojoules(month.w_prime_joules)} kJ`}</td>
     <td>{month.ftp === null ? '—' : `${month.ftp} W`}</td>
     <td>{month.wkg === null ? '—' : month.wkg.toFixed(2)}</td>
    </tr>)}</tbody>
   </table>
  </details>
 </section>;
}
