// Aerobic progress (Training Analysis): Efficiency Factor ride by ride with a rolling line, and decoupling per long
// steady ride. The backend picks the steady rides and works out every value; this only words and scales them.

export type Setting = 'outdoor' | 'indoor';
export type LeftOutReason = 'short' | 'no_power_or_heart_rate' | 'not_analysed' | 'no_zones' | 'uneven' | 'hard' | 'easy';

export interface SteadyRide {
 id: number;
 name: string;
 date: string;
 indoor: boolean;
 ef: number;
 rolling_ef: number;
 decoupling: number | null;
 // 'short': under the steady hour decoupling needs; 'none': no steady hour found; 'unavailable': the recording
 // couldn't be read again; 'pending': not worked out yet.
 decoupling_status: 'measured' | 'short' | 'none' | 'unavailable' | 'pending';
}

export type Trend = {status: 'too_few'; rides: number; needed: number; needed_days: number}
 | {status: 'up' | 'down' | 'flat'; rides: number; since: string; first: number; latest: number; change_pct: number};

export interface AerobicProgress {
 window_days: number;
 rolling_days: number;
 decoupling_good_pct: number;
 rides: SteadyRide[];
 trends: Partial<Record<Setting, Trend>>;
 considered: number;
 left_out: {reason: LeftOutReason; count: number; rides: {id: number; name: string; date: string}[]}[];
 rule_confirmed: boolean;
 how: string;
}

export const SETTING_LABEL: Record<Setting, string> = {outdoor: 'Outdoor', indoor: 'Indoor'};

export const REASON_LABEL: Record<LeftOutReason, string> = {
 short: 'Too short',
 no_power_or_heart_rate: 'No measured power or heart rate',
 not_analysed: 'Not analysed yet',
 no_zones: 'No FTP for that day',
 uneven: 'Power too uneven',
 hard: 'Too hard for a steady ride',
 easy: 'Too easy for a steady ride',
};

export const DECOUPLING_STATUS: Record<Exclude<SteadyRide['decoupling_status'], 'measured'>, string> = {
 short: 'Under an hour',
 none: 'No steady hour',
 unavailable: 'Recording not available',
 pending: 'Not worked out yet',
};

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? '' : 's'}`;

// The setting the heading speaks for: one with a trend before one without, then the one with more steady rides.
export function headlineSetting(progress: AerobicProgress): Setting | null {
 const settings = (Object.keys(progress.trends) as Setting[]).filter(setting => progress.trends[setting]!.rides > 0);
 if (!settings.length) return null;
 return settings.reduce((best, setting) => {
  const [a, b] = [progress.trends[best]!, progress.trends[setting]!];
  const rank = (trend: Trend) => (trend.status === 'too_few' ? 0 : 1000) + trend.rides;
  return rank(b) > rank(a) ? setting : best;
 });
}

export function aerobicFinding(progress: AerobicProgress, month: (iso: string) => string): string {
 const setting = headlineSetting(progress);
 if (!setting) return 'No steady endurance rides in the last 12 months';
 const trend = progress.trends[setting]!;
 if (trend.status === 'too_few') return 'Too few steady rides yet to show a trend';
 const prefix = Object.keys(progress.trends).length > 1 ? `${SETTING_LABEL[setting]}: ` : '';
 const change = trend.status === 'up' ? 'More power' : trend.status === 'down' ? 'Less power' : 'About the same power';
 const text = `${change} at the same heart rate since ${month(trend.since)}`;
 return prefix ? prefix + text[0].toLowerCase() + text.slice(1) : text;
}

// One line per setting: the change between the first and latest averages, or what a trend still needs.
export function trendLine(setting: Setting, trend: Trend, rollingDays: number): string {
 if (trend.status === 'too_few') {
  return `${SETTING_LABEL[setting]}: ${count(trend.rides, 'steady ride')}. A trend needs ${trend.needed} at least ${trend.needed_days} days apart.`;
 }
 const sign = trend.change_pct > 0 ? '+' : '';
 return `${SETTING_LABEL[setting]}: Efficiency Factor ${trend.first.toFixed(2)} → ${trend.latest.toFixed(2)} `
  + `(${sign}${trend.change_pct}%), first and latest ${rollingDays}-day averages, from ${count(trend.rides, 'steady ride')}.`;
}

// A padded value range with round ends, so the axis labels read cleanly.
export function efRange(values: number[]): {low: number; high: number} {
 const low = Math.floor((Math.min(...values) - 0.05) * 10) / 10;
 const high = Math.ceil((Math.max(...values) + 0.05) * 10) / 10;
 return {low: Math.max(0, low), high};
}

export function decouplingRange(values: number[], good: number): {low: number; high: number} {
 return {low: Math.min(0, Math.floor(Math.min(...values))), high: Math.max(good + 2, Math.ceil(Math.max(...values)) + 1)};
}
