import type {RepeatabilityData, RepeatabilityRide} from '../api/performance';

const DAY_MS = 86_400_000;

export const minutes = (seconds: number) => Math.round(seconds / 60);

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

// Days from the first date to the second, both YYYY-MM-DD.
export function daysBetween(from: string, to: string) {
 return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

// Rides in the latest recent_days, and the rest of the season before them.
export function splitRecent(data: RepeatabilityData) {
 const recent = (ride: RepeatabilityRide) => daysBetween(ride.date, data.today) < data.rules.recent_days;
 return {recent: data.rides.filter(recent), earlier: data.rides.filter(ride => !recent(ride))};
}

function recentLabel(data: RepeatabilityData) {
 const days = data.rules.recent_days;
 return days % 7 === 0 ? `the last ${days / 7} weeks` : `the last ${days} days`;
}

function most(values: number[]) {
 return values.length ? Math.max(...values) : null;
}

// The card's title: how many hard efforts the rider fits in a ride lately, against the rest of the season.
export function effortsFinding(data: RepeatabilityData) {
 const {recent, earlier} = splitRecent(data);
 const counted = (rides: RepeatabilityRide[]) => rides.flatMap(ride => ride.hard_efforts === null ? [] : [ride.hard_efforts]);
 const latest = most(counted(recent));
 const before = most(counted(earlier));
 if (!data.rides.length) return 'No rides with power checked for hard efforts yet';
 if (latest === null && before === null) return 'Hard efforts need a critical power estimate';
 if (latest === null) return `Up to ${plural(before!, 'hard effort')} a ride this season, none counted in ${recentLabel(data)}`;
 const lead = `Up to ${plural(latest, 'hard effort')} a ride in ${recentLabel(data)}`;
 return before === null ? lead : `${lead}, against ${before} earlier in the season`;
}

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

// How much the fifth hard effort falls short of the first, on recent rides with five or more, else the season's.
export function fadeFinding(data: RepeatabilityData) {
 const {recent} = splitRecent(data);
 const fifth = data.rules.fade_effort === 5 ? 'fifth' : `effort ${data.rules.fade_effort}`;
 const fades = (rides: RepeatabilityRide[]) => rides.flatMap(ride => ride.fade_pct === null ? [] : [ride.fade_pct]);
 const latest = fades(recent);
 const season = fades(data.rides);
 const values = latest.length ? latest : season;
 if (!values.length) return `No ride had ${data.rules.fade_effort} hard efforts to compare yet`;
 const fade = Math.round(average(values));
 const when = latest.length ? `in ${recentLabel(data)}` : 'this season';
 const rides = plural(values.length, 'ride');
 if (fade === 0) return `The ${fifth} hard effort matched the first ${when} (${rides})`;
 return `The ${fifth} hard effort averaged ${Math.abs(fade)}% ${fade > 0 ? 'below' : 'above'} the first ${when} (${rides})`;
}

// The longest stretch at threshold lately, against the longest before it.
export function thresholdFinding(data: RepeatabilityData) {
 const {recent, earlier} = splitRecent(data);
 const longest = (rides: RepeatabilityRide[]) => most(rides.flatMap(ride => ride.tte_seconds === null ? [] : [ride.tte_seconds]));
 const latest = longest(recent);
 const before = longest(earlier);
 const min = data.rules.tte_min_minutes;
 if (latest === null && before === null) return `No stretch of ${min} minutes or more at threshold yet`;
 if (latest === null) return `Threshold held for up to ${minutes(before!)} min this season, not in ${recentLabel(data)}`;
 const lead = `Threshold held for ${minutes(latest)} min in ${recentLabel(data)}`;
 if (before === null) return lead;
 const change = minutes(latest) - minutes(before);
 if (change === 0) return `${lead}, as long as earlier in the season`;
 return `${lead}, ${change > 0 ? 'up' : 'down'} from ${minutes(before)} min earlier in the season`;
}

// Notes on rides with power that the charts leave out, in the rider's words.
export function leftOutNotes(data: RepeatabilityData) {
 const {not_worked_out: waiting, no_recording: gone = 0, no_cp: noCp, no_threshold: noThreshold} = data.left_out;
 const notes = [];
 if (waiting) notes.push(`${plural(waiting, 'ride')} with power ${waiting === 1 ? 'hasn’t' : 'haven’t'} been checked yet. Opening a ride checks it.`);
 if (gone) notes.push(`${plural(gone, 'ride')} with power ${gone === 1 ? 'has' : 'have'} no recording left to check, so ${gone === 1 ? 'it isn’t' : 'they aren’t'} shown.`);
 if (noCp) notes.push(`${plural(noCp, 'ride')} had no critical power estimate for ${noCp === 1 ? 'its' : 'their'} date, so hard efforts weren’t counted.`);
 if (noThreshold) notes.push(`${plural(noThreshold, 'ride')} had no FTP or critical power for ${noThreshold === 1 ? 'its' : 'their'} date, so time at threshold wasn’t measured.`);
 return notes;
}
