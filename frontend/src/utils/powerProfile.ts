import {formatDay} from './calendarDates';
import type {PowerProfileData, PowerProfilePeriod} from '../api/performance';
import type {TeamPowerProfile} from '../api/coach';
import type {PowerProfileGap} from '../api/guides';

type Durations = PowerProfileData['durations'];

const join = (items: string[]) => items.length < 2 ? items.join('')
 : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

const names = (seconds: number[] = [], durations: Durations) =>
 join(seconds.map(value => durations.find(d => d.seconds === value)?.duration ?? `${value} s`));

// How a duration sits against the rider's own average, as words (never colour alone).
export function relativeLabel(seconds: number, period: PowerProfilePeriod) {
 if (period.relative?.[String(seconds)] === undefined) return 'No best';
 if (period.strengths?.includes(seconds)) return 'Relative strength';
 if (period.limiters?.includes(seconds)) return 'Relative limiter';
 return 'Near your average';
}

// Why a block can't be judged, naming what would fill the gap.
export function notJudgedReason(period: PowerProfilePeriod, minRides: number) {
 if (period.reason === 'few_rides') {
  return period.rides_with_power
   ? `Only ${period.rides_with_power} ride${period.rides_with_power === 1 ? '' : 's'} with power in this period; at least ${minRides} are needed to judge the shape.`
   : 'No rides with power in this period. Ride with a power meter or smart trainer, then import from Strava or a FIT file.';
 }
 if (period.reason === 'no_20_min') return 'No 20-minute power best in this period, and every duration is compared with it.';
 return 'Too few of the 5 s, 1, 5 and 20-minute durations have a best in this period.';
}

// The heading: what the latest 90 days show, relative to the rider's own other durations.
export function powerProfileFinding(data: PowerProfileData) {
 const current = data.periods[0];
 if (!current?.judged) return 'Not enough measured efforts to judge your power profile yet';
 const strengths = names(current.strengths, data.durations);
 const limiters = names(current.limiters, data.durations);
 if (!strengths && !limiters) {
  const measured = data.durations.filter(({seconds}) => current.relative?.[String(seconds)] !== undefined).map(d => d.seconds);
  return `Your ${names(measured, data.durations)} power ${measured.length > 1 ? 'are' : 'is'} evenly matched: an all-rounder shape`;
 }
 const phrase = (list: string, count: number, noun: string) => count > 1 ? `${list} are your relative ${noun}s` : `${list} is your relative ${noun}`;
 const parts = [strengths && phrase(strengths, current.strengths!.length, 'strength'),
  limiters && phrase(limiters, current.limiters!.length, 'limiter')].filter(Boolean);
 return `${current.type_label} shape: ${parts.join('; ')}`;
}

// How the latest block's shape compares with the latest earlier block that could be judged.
export function profileChange(data: PowerProfileData) {
 const [current, ...earlier] = data.periods;
 const previous = earlier.find(period => period.judged);
 if (!current?.judged || !previous) return null;
 // Only durations measured in both blocks can have moved.
 const measured = data.durations.filter(({seconds}) => relativeLabel(seconds, current) !== 'No best' && relativeLabel(seconds, previous) !== 'No best');
 const moved = measured.filter(({seconds}) => relativeLabel(seconds, current) !== relativeLabel(seconds, previous))
  .map(({seconds, duration}) => `${duration} went from ${relativeLabel(seconds, previous).toLowerCase()} to ${relativeLabel(seconds, current).toLowerCase()}`);
 const since = `the 90 days to ${formatDay(previous.end)}`;
 const type = current.type === previous.type ? '' : `${previous.type_label} to ${current.type_label?.toLowerCase()}`;
 if (!moved.length && !type) return `Same shape as ${since} (${previous.type_label?.toLowerCase()}).`;
 return `Since ${since}: ${join([type, ...moved].filter(Boolean))}.`;
}

// A line a coach can add to the athlete's limiters, or '' when the profile shows none.
export function limiterNote(data: PowerProfileData) {
 const current = data.periods[0];
 if (!current?.judged || !current.limiters?.length) return '';
 const limiters = join(current.limiters.map(value => {
  const duration = data.durations.find(d => d.seconds === value);
  return duration ? `${duration.duration} (${duration.tests})` : `${value} s`;
 }));
 return `Power profile, 90 days to ${formatDay(current.end)}: ${limiters} relatively weak against their other durations.`;
}

// "How this is worked out" for the latest block: the method with the profile's values, then each duration's
// best against the 20-minute best and the reference shape, in this rider's numbers.
export function profileHow(data: PowerProfileData, coached = false) {
 const [your, you] = coached ? ['their', 'they'] : ['your', 'you'];
 const label = (seconds: number) => data.durations.find(d => d.seconds === seconds)?.duration ?? `${seconds} s`;
 const reference = (seconds: number) => data.even_shape.find(point => point.seconds === seconds)?.ratio;
 const shape = data.even_shape.filter(point => point.seconds !== 1200).map(point => `${label(point.seconds)} ${point.ratio}×`).join(', ');
 const needed = data.min_durations ? `, a 20 min best and ${data.min_durations} durations with a best` : ' and a 20 min best';
 const method = `Each best from the last ${data.window_days} days is divided by ${your} 20 min best and set against a reference `
  + `shape (${shape} of 20 min power). That is then compared with the average of the durations ${you} have a best for, 100: `
  + `${data.margin_pct}% or more above is a relative strength, ${data.margin_pct}% or more below a relative limiter. `
  + `A period is judged once it has ${data.min_rides} rides with power${needed}. It describes ${coached ? 'this rider' : 'you'}, `
  + `not a ranking against other riders, and a duration ${you} haven’t ridden all-out yet reads lower than it is.`;
 const current = data.periods[0];
 const anchor = current?.efforts.find(effort => effort.seconds === 1200);
 if (!current?.judged || !anchor) return {method, lines: [] as string[]};
 const Your = your[0].toUpperCase() + your.slice(1);
 const lines = current.efforts.flatMap(effort => {
  const value = current.relative?.[String(effort.seconds)];
  if (value === undefined) return [];
  const gap = value - 100;
  const kind = relativeLabel(effort.seconds, current);
  const against = gap === 0 ? `on ${your} own average` : `${Math.abs(gap)}% ${gap > 0 ? 'above' : 'below'} ${your} own average`
   + (kind === 'Near your average' ? '' : `: a ${kind.toLowerCase()}`);
  if (effort.seconds === 1200) {
   return [`${Your} 20 min best, ${effort.watts} W, is what the others are divided by; against ${your} average it sits at ${value}, ${against}.`];
  }
  const ratio = (effort.watts / anchor.watts).toFixed(2);
  return [`${Your} ${effort.duration} best, ${effort.watts} W, is ${ratio}× ${your} 20 min best of ${anchor.watts} W; the reference is `
   + `${reference(effort.seconds)}×, so ${effort.duration} power sits at ${value}, ${against}.`];
 });
 return {method, lines};
}

// The weekly-plan switch's rule: which session each limiter gets, and in which weeks; '' without the rule.
export function limiterRuleText(rule: PowerProfileData['limiter_rule']) {
 if (!rule?.sessions.length || !rule.weeks.length) return '';
 const sessions = rule.sessions.map(item => `${item.duration}, ${item.session}`).join('; ');
 return `Each limiter has its own session: ${sessions}. Only ${join(rule.weeks)} weeks lean toward it.`;
}

// The coach's team table cell: "Time trial or climbing · limiter 5 s", or that there's too little data.
export function teamProfileLine(profile: TeamPowerProfile) {
 if (!profile.judged) return 'Too little data';
 const limiter = profile.limiters.length ? `limiter ${join(profile.limiters.map(limiter => limiter.duration))}` : 'no limiter';
 return `${profile.type_label} · ${limiter}`;
}

// The Guides setup step's note while the profile can't be judged: what rides would fill it in.
export function profileGapNote({reason, rides_with_power: rides, min_rides: needed, window_days: days}: PowerProfileGap) {
 const fill = 'fill in your power profile';
 if (reason === 'few_rides') {
  if (!rides) return `No rides with power in the last ${days} days. ${needed} rides with a power meter or smart trainer ${fill}.`;
  const more = needed - rides;
  return `Only ${rides} ride${rides === 1 ? '' : 's'} with power in the last ${days} days. ${more} more ${more === 1 ? 'fills' : 'fill'} in your power profile.`;
 }
 if (reason === 'no_20_min') return `No 20-minute power best in the last ${days} days. A ride with a hard 20 minutes fills in your power profile.`;
 return `Too few short bests in the last ${days} days. Rides with a sprint, a hard minute or a hard 5 minutes ${fill}.`;
}
