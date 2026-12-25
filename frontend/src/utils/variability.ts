// Variability Index over time (services/variability.py): normalized power / average power for each endurance ride,
// with races apart. The backend picks the rides and does the working; this words and scales it.

export type Setting = 'outdoor' | 'indoor';
export type Kind = Setting | 'race';
export type LeftOutReason = 'no_power' | 'estimated_power' | 'no_ftp' | 'hard' | 'easy';

export interface VariabilityRide {
 id: number;
 name: string;
 date: string;
 kind: Kind;
 vi: number;
 avg_power: number;
 normalized_power: number;
 // The median of the last few rides in the same setting; null for a race and until there are enough rides.
 typical: number | null;
}

interface Counted {rides: number; typical: number | null}
export type Comparison = Counted & (
 {status: 'too_few'; recent: null; before: null; since: null}
 | {status: 'less_even' | 'more_even' | 'same'; recent: number; before: number; since: string}
);

export interface Variability {
 today: string;
 rides: VariabilityRide[];
 settings: Partial<Record<Setting, Comparison>>;
 races: Counted;
 left_out: {reason: LeftOutReason; count: number}[];
 considered: number;
 typical_rides: number;
 how: string;
 rule_confirmed: boolean;
}

export const KIND_LABEL: Record<Kind, string> = {outdoor: 'Outdoor', indoor: 'Indoor', race: 'Race'};

const LEFT_OUT_LABEL: Record<LeftOutReason, string> = {
 no_power: 'with no power recorded',
 estimated_power: 'with power estimated, not measured',
 no_ftp: 'with no confirmed FTP',
 hard: 'harder than endurance',
 easy: 'easier than endurance',
};

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? '' : 's'}`;
const two = (value: number) => value.toFixed(2);

// The setting the heading speaks for: one that changed, then one that stayed the same, then one that couldn't be
// compared; the one with more rides when both are alike.
const RANK: Record<Comparison['status'], number> = {less_even: 0, more_even: 0, same: 1, too_few: 2};
export function headlineSetting(data: Variability): Setting | null {
 const settings = (Object.keys(data.settings) as Setting[]).filter(setting => data.settings[setting]!.rides > 0);
 return settings.sort((a, b) => RANK[data.settings[a]!.status] - RANK[data.settings[b]!.status]
  || data.settings[b]!.rides - data.settings[a]!.rides)[0] ?? null;
}

export function variabilityFinding(data: Variability): string {
 const setting = headlineSetting(data);
 if (!setting) return 'No endurance rides with power and a confirmed FTP yet';
 const item = data.settings[setting]!;
 const rides = `${KIND_LABEL[setting]} endurance rides`;
 if (item.status === 'too_few') return `${rides}: typical Variability Index ${two(item.typical!)}`;
 const numbers = `Variability Index ${two(item.recent)}, ${two(item.before)} before`;
 if (item.status === 'less_even') return `${rides} are less even lately: ${numbers}`;
 if (item.status === 'more_even') return `${rides} are more even lately: ${numbers}`;
 return `${rides} are about as even as before: ${numbers}`;
}

export function comparisonLine(data: Variability, setting: Setting, date: (iso: string) => string): string {
 const item = data.settings[setting]!;
 const label = KIND_LABEL[setting];
 if (!item.rides) return `${label}: no endurance rides in the last 12 months.`;
 if (item.status === 'too_few') {
  return `${label}: typically ${two(item.typical!)} over ${count(item.rides, 'ride')}. A comparison needs ${2 * data.typical_rides}.`;
 }
 return `${label}: ${two(item.recent)} over the last ${data.typical_rides} rides (since ${date(item.since)}), `
  + `${two(item.before)} over the ${item.rides - data.typical_rides} before.`;
}

export function racesLine(data: Variability): string | null {
 if (!data.races.rides) return null;
 return `Races: typically ${two(data.races.typical!)} over ${count(data.races.rides, 'race')}, at any intensity and not part of the comparison.`;
}

export function leftOutSummary(data: Variability): string | null {
 const total = data.left_out.reduce((sum, item) => sum + item.count, 0);
 if (!total) return null;
 const parts = data.left_out.map(item => `${item.count} ${LEFT_OUT_LABEL[item.reason]}`);
 return `${total} of ${count(data.considered, 'ride')} in the last 12 months ${total === 1 ? 'is' : 'are'} left out: ${parts.join(', ')}.`;
}

// Whether a kind has a line to draw: medians on at least two days, since one point draws nothing.
export function hasTypicalLine(rides: VariabilityRide[], kind: Kind): boolean {
 return new Set(rides.filter(ride => ride.kind === kind && ride.typical !== null).map(ride => ride.date)).size > 1;
}

// Most rides sit between 1.0 and 1.3, so the axis stops at 1.5: a rare stop-start ride above it is drawn at the top
// edge and counted, instead of flattening every other ride.
export const AXIS_TOP = 1.5;
export function axisRange(values: number[]): {low: number; high: number; above: number} {
 const low = Math.min(1, Math.floor(Math.min(...values) * 10) / 10);
 const high = Math.min(AXIS_TOP, Math.max(1.2, Math.ceil(Math.max(...values) * 10) / 10));
 return {low, high, above: values.filter(value => value > high).length};
}
