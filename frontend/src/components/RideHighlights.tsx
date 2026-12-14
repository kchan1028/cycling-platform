import type {RideHighlight} from '../types/types';
import {effortDuration} from '../utils/rideFormat';
import ChartHeading from './ChartHeading';
import {bestScope, highlightsFinding} from '../utils/chartFindings';
import './rideHighlights.css';

const number = new Intl.NumberFormat(undefined, {maximumFractionDigits: 2});
const signed = new Intl.NumberFormat(undefined, {maximumFractionDigits: 2, signDisplay: 'exceptZero'});

function Highlight({effort, onFocus}: {
 effort: RideHighlight;
 onFocus?: (start: number, duration: number) => void;
}) {
 const scope = bestScope(effort);
 const metric = effort.metric === 'power' ? 'power' : 'cadence';
 const unit = effort.metric === 'power' ? 'W' : 'rpm';
 const label = effort.kind === 'best' ? `New ${scope}` : effort.kind === 'tied' ? `Matched ${scope}` : `Near ${scope}`;
 const title = `${effortDuration(effort.seconds)} ${metric}`;
 const start = effort.start_seconds;
 return <li className="ride-highlight">
  <span className="ride-highlight-badge" data-kind={effort.kind}>{label}</span>
  <span className="ride-highlight-label">{title}</span>
  <strong>{number.format(effort.value)} {unit}</strong>
  <small>{signed.format(effort.value - effort.previous_value)} {unit} vs. {number.format(effort.previous_value)} {unit}</small>
  {onFocus && start !== null && <button type="button" className="ride-interval-focus" onClick={() => onFocus(start, effort.seconds)}
   aria-label={`Show ${title} effort on timeline`}>Show effort</button>}
 </li>;
}

export default function RideHighlights({highlights, onFocus}: {
 highlights: RideHighlight[];
 onFocus?: (start: number, duration: number) => void;
}) {
 const render = (effort: RideHighlight) => <Highlight key={`${effort.metric}-${effort.seconds}`} effort={effort} onFocus={onFocus}/>;
 const more = highlights.length - 3;
 const partial = highlights.find(effort => effort.partial);
 const unanalysed = partial?.unanalysed_rides ?? 0;
 return <section className="ride-analysis-panel" aria-label="Ride highlights">
  <ChartHeading kind="Ride highlights" finding={highlightsFinding(highlights)}/>
  <ul className="ride-highlights">{highlights.slice(0, 3).map(render)}</ul>
  {more > 0 && <details className="ride-highlights-more">
   <summary>Show {more} more</summary>
   <ul className="ride-highlights">{highlights.slice(3).map(render)}</ul>
  </details>}
  <p className="ride-zones-note">Compared with saved efforts before this ride. A near best is within 3% of the previous best.
   {unanalysed > 0 && ` ${unanalysed.toLocaleString()} earlier ${unanalysed === 1 ? "ride hasn't" : "rides haven't"} been analysed yet, so a "best since" covers only the rides after the latest of them.`}</p>
 </section>;
}
