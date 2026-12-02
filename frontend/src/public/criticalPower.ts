import {EXAMPLES} from './training-data';
import {powerSeries} from './normalizedPower';

// Worked numbers for the critical power guide: an illustrative rider whose CP
// equals the guides' 250 W FTP, with a W′ near published group averages.
export const CP = 250;
export const W_PRIME = 20_000;   // joules
const SET_GAP_S = 300;           // this long below CP separates one block of surges from the next
const SURGE_S = 20;              // each "corner exit" in the Crit surges example

// Seconds until W′ is empty at a constant power above CP: W′ ÷ (power − CP).
export const timeToEmpty = (watts: number, cp = CP, wPrime = W_PRIME) => wPrime / (watts - cp);

// Skiba et al. (2012) recovery time constant, in seconds, when riding `below` watts under CP.
export const recoveryTau = (below: number) => 546 * Math.exp(-0.01 * below) + 316;

// Share of spent W′ won back after `seconds` at a power under CP.
export const shareRecovered = (watts: number, seconds: number, cp = CP) => 1 - Math.exp(-seconds / recoveryTau(cp - watts));

// W′ balance each second (Skiba et al., 2012): every joule spent above CP is
// won back exponentially, with one time constant set by the mean power of all
// the below-CP seconds in the session, as in the original model.
export function wBalance(watts: number[], cp = CP, wPrime = W_PRIME) {
 const below = watts.filter(w => w < cp);
 const tau = recoveryTau(cp - below.reduce((a, w) => a + w, 0) / below.length);
 const decay = Math.exp(-1 / tau);
 let spent = 0;
 return watts.map(w => wPrime - (spent = spent * decay + Math.max(0, w - cp)));
}

// The Crit surges 2 × 10 example, ridden at target by the worked rider.
export function critSurges() {
 const watts = powerSeries(EXAMPLES.critSurges.structure)!;   // fully timed %FTP (pinned by the test)
 const balance = wBalance(watts);
 const sets: {low: number; before: number}[] = [];   // each block of surges: W′ before it and its lowest point
 let belowRun = Infinity;
 watts.forEach((w, i) => {
  if (w <= CP) { belowRun++; return; }
  if (belowRun >= SET_GAP_S) sets.push({before: balance[i - 1], low: balance[i]});
  sets[sets.length - 1].low = Math.min(sets[sets.length - 1].low, balance[i]);
  belowRun = 0;
 });
 return {
  watts, balance, sets,
  minutes: watts.length / 60,
  spentAboveCp: watts.reduce((a, w) => a + Math.max(0, w - CP), 0),
  surgeCost: (Math.max(...watts) - CP) * SURGE_S,
 };
}
