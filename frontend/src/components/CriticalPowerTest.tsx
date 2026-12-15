import React, {useEffect, useState} from 'react';
import {acceptCpTest, decideCpProposal, getCpTests, scheduleCpTest, type CpTestResult, type CpTestState} from '../api/cpTest';

const kj = (joules: number) => `${(joules / 1000).toFixed(1)} kJ`;
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {day: 'numeric', month: 'short', year: 'numeric'});

const WHY: Record<Exclude<CpTestResult['status'], 'fitted'>, string> = {
 not_ridden: 'Not ridden yet. Match the test ride to it in Activities once it’s done.',
 no_power: 'No measured power for the efforts: ride it with a power meter or smart trainer.',
 expired: 'Ridden more than 90 days ago, so it’s no longer used. Schedule a new test.',
 too_short: 'There’s no 12-minute effort in the ride, so the test can’t be fitted.',
 not_separate: 'The best 3 minutes fall inside the best 12 minutes, so it reads as one effort. Ride the two efforts separately, with the easy spin between.',
 not_all_out: 'The two efforts don’t fit a critical power: the 3-minute effort needs to be clearly harder than the 12-minute one.',
};

// The critical power test: schedule one, see each test's fit, and use it as CP and W′ (sent to the coach for
// approval when the rider has one). With athleteId, the coach's view of their athlete.
export default function CriticalPowerTest({athleteId}: {athleteId?: string}) {
 const coachView = athleteId !== undefined;
 const [state, setState] = useState<CpTestState | null>(null);
 const [date, setDate] = useState('');
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');

 useEffect(() => {
  let current = true;
  getCpTests(athleteId).then(value => { if (current) setState(value); }).catch(() => {});   // optional panel
  return () => { current = false; };
 }, [athleteId]);

 const act = async (change: () => Promise<CpTestState>) => {
  setBusy(true); setError('');
  try { setState(await change()); return true; }
  catch (err) {
   setError(err.message);
   // A refused change (a withdrawn result, say) may have changed what's waiting: show it as it is now.
   getCpTests(athleteId).then(setState).catch(() => {});
   return false;
  }
  finally { setBusy(false); }
 };

 if (!state) return null;
 const {current, proposal} = state;
 return (
  <section className="training-analysis-panel cp-test" aria-labelledby="cp-test-heading">
   <h2 id="cp-test-heading">Critical power test</h2>
   <p>Two all-out efforts, 3 and 12 minutes, about {state.minutes} minutes in all. Critical power and W′ are fitted from those
    two efforts alone, and an accepted test is used for W′ balance and race pacing for the next 90 days.</p>
   {current && <p><strong>In use:</strong> CP {current.cp_watts} W, W′ {kj(current.w_prime_joules)}, from the test on {day(current.tested_on)}.</p>}
   {proposal && (coachView ? (
    <div className="cp-test-proposal" role="status">
     <p><strong>Waiting for your approval:</strong> CP {proposal.cp_watts} W, W′ {kj(proposal.w_prime_joules)} from the test on {day(proposal.tested_on)}.</p>
     <button type="button" disabled={busy} onClick={() => void act(() => decideCpProposal(athleteId!, proposal.id, true))}>Approve</button>{' '}
     <button type="button" className="outline" disabled={busy} onClick={() => void act(() => decideCpProposal(athleteId!, proposal.id, false))}>Decline</button>
    </div>
   ) : <p role="status">Sent to your coach: CP {proposal.cp_watts} W, W′ {kj(proposal.w_prime_joules)}. It’s used once they approve it.</p>)}
   {state.tests.length > 0 && <ul className="cp-test-list">
    {state.tests.map(test => (
     <li key={test.workout_id}>
      <strong>{day(test.date)}</strong>{': '}
      {test.status === 'fitted' ? <>
       CP {test.cp_watts} W, W′ {kj(test.w_prime_joules!)} (3 min at {test.three_minute_watts} W, 12 min at {test.twelve_minute_watts} W).
       {!coachView && current?.revision !== test.revision && proposal?.revision !== test.revision &&
        <>{' '}<button type="button" disabled={busy} onClick={() => void act(() => acceptCpTest(test))}>Use this test</button></>}
      </> : WHY[test.status]}
     </li>
    ))}
   </ul>}
   <form className="cp-test-schedule" onSubmit={async event => {
    event.preventDefault();
    if (await act(() => scheduleCpTest(date, athleteId))) setDate('');
   }}>
    <label>{coachView ? 'Schedule a test for' : 'Schedule a test on'}
     <input type="date" required value={date} disabled={busy}
      onChange={event => setDate(event.target.value)}/></label>
    <button type="submit" className="outline" disabled={busy || !date}>Add to calendar</button>
   </form>
   {error && <p role="alert" className="cp-test-error">{error}</p>}
  </section>
 );
}
