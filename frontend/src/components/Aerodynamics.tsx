import React, {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {getDragTests, type DragTests, type DragTestSummary} from '../api/dragTest';
import {dragFinding} from '../utils/dragTest';
import DragPositions from './DragPositions';
import RuleNote from './RuleNote';
import './dragTest.css';

export interface DragTestsState {data?: DragTests; error: string; retry: () => void}

// The rider's drag tests. A failed load leaves the rest of Lab.
export function useDragTests(): DragTestsState {
 const [data, setData] = useState<DragTests>();
 const [error, setError] = useState('');
 const [attempt, setAttempt] = useState(0);
 useEffect(() => {
  const controller = new AbortController();
  setData(undefined); setError('');
  getDragTests(controller.signal).then(result => {
   if (!Array.isArray(result?.tests)) throw new Error('The reply had no tests.');
   if (!controller.signal.aborted) setData(result);
  }).catch(err => { if (!controller.signal.aborted) setError(err.message || 'Could not load your drag tests.'); });
  return () => controller.abort();
 }, [attempt]);
 return {data, error, retry: () => setAttempt(value => value + 1)};
}

export const aerodynamicsTitle = ({data}: DragTestsState) => !data ? undefined
 : data.tests.length ? dragFinding(data.tests[0].positions, data.tests[0].comparisons) ?? 'No drag area from your latest test'
 : 'No drag test yet';

const day = (moment: string) => new Date(moment).toLocaleDateString(undefined, {day: 'numeric', month: 'short', year: 'numeric'});

// A named test can have no drag area: no confirmed weight, or none of its pairs could be used.
function TestResult({test, heading}: {test: DragTestSummary; heading?: string}) {
 return test.positions.length
  ? <DragPositions positions={test.positions} comparisons={test.comparisons} heading={heading}/>
  : <p>No drag area could be worked out. Open the ride to see why.</p>;
}

function HowToTest() {
 return <ol className="drag-steps">
  <li>Pick a quiet, flat, straight road at least 1.5 km long, on a calm day.</li>
  <li>Ride it out and back at a steady effort above 25 km/h, holding one position. Don’t coast.</li>
  <li>Change position and repeat. Three pairs in each position tell far more than one.</li>
  <li>Open the ride here and name the position on each pair.</li>
 </ol>;
}

// Lab's Aerodynamics card: the latest drag test in full, earlier ones below, and how to do one.
export default function Aerodynamics({state}: {state: DragTestsState}) {
 const {data, error, retry} = state;
 if (!data) return error
  ? <div><p role="status">Couldn’t load your drag tests. {error}</p>
   <button type="button" className="outline" onClick={retry}>Try again</button></div>
  : <p role="status">Loading drag tests…</p>;
 const [latest, ...earlier] = data.tests;
 if (!latest) return <div className="drag-test"><p>An out-and-back ride with a power meter shows your drag area (CdA), and which position is faster.</p><HowToTest/></div>;
 return <div className="drag-test">
  <p>Latest test: <Link to={`/activities/${latest.ride}`}>{latest.name || 'Ride'}</Link>, {day(latest.started_at)}</p>
  <TestResult test={latest} heading={aerodynamicsTitle(state)}/>
  {earlier.length > 0 && <details><summary>Earlier tests ({earlier.length})</summary>
   <p>Each day has its own wind, road and clothing, so compare positions within a test, not between tests.</p>
   {earlier.map(test => <section key={test.ride} aria-label={`Drag test ${day(test.started_at)}`}>
    <p><Link to={`/activities/${test.ride}`}>{test.name || 'Ride'}</Link>, {day(test.started_at)}</p>
    <TestResult test={test}/>
   </section>)}
  </details>}
  <details><summary>How to do a test</summary><HowToTest/></details>
  <RuleNote confirmed={data.rule_confirmed}><p>The slope and a steady wind cancel between the two ways. The rest of your power,
   after tyres and changes of speed, is spent on the air. It’s an estimate: side wind and drafting can’t be seen in the data.</p></RuleNote>
 </div>;
}
