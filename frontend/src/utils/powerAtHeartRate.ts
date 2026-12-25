// Power at the same heart rate (Training Analysis): average watts in a heart-rate band, month by month. The backend works
// out every value and which months have enough riding; this only words and scales them.
export type Setting = 'outdoor' | 'indoor';
export interface BandMonth {month: string; watts: number | null; minutes: number; rides: number}
export interface BandChange {status: 'too_few' | 'up' | 'down' | 'flat'; first: string | null; latest: string | null; pct: number | null}
export interface BandSeries {setting: Setting; bpm: number; low: number; high: number; months: BandMonth[]; change: BandChange}
export interface PowerAtHeartRate {
 today: string;
 months: string[];
 series: BandSeries[];
 rides: number;
 left_out: {no_power_or_heart_rate: number; waiting: number; denied: number; unavailable: number; no_minutes: number};
 rule_confirmed: boolean;
 rule: {warmup_minutes: number; window_minutes: number; max_coasting_seconds: number; surge_share: number; surge_seconds: number; min_minutes: number; min_rides: number; change_pct: number};
}

const isMonth = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const numbers = (value: unknown, keys: string[]) => Boolean(value) && keys.every(key => Number.isFinite((value as Record<string, unknown>)[key]));

// The months a change names must have watts, or the heading would have none to state.
function isChange({change, months}: BandSeries): boolean {
 const named = (month: unknown) => months.some(value => value.month === month && value.watts !== null);
 if (change?.status === 'too_few') return named(change.first) && change.latest === null;
 return ['up', 'down', 'flat'].includes(change?.status) && named(change.first) && named(change.latest);
}

function isSeries(value: BandSeries, months: string[]): boolean {
 return numbers(value, ['bpm', 'low', 'high']) && (value.setting === 'outdoor' || value.setting === 'indoor')
  && Array.isArray(value.months) && value.months.length === months.length
  && value.months.every((month, index) => month?.month === months[index] && numbers(month, ['minutes', 'rides'])
   && (month.watts === null || Number.isFinite(month.watts)))
  && isChange(value);
}

/** Whether a response has everything the chart reads, so anything else shows the reload state instead of failing to draw. */
export function isPowerAtHeartRate(data: unknown): data is PowerAtHeartRate {
 const value = data as PowerAtHeartRate | null | undefined;
 return Boolean(value) && Array.isArray(value!.months) && value!.months.length > 1 && value!.months.every(isMonth)
  && Array.isArray(value!.series) && value!.series.every(series => isSeries(series, value!.months))
  && Number.isFinite(value!.rides) && typeof value!.rule_confirmed === 'boolean'
  && numbers(value!.left_out, ['no_power_or_heart_rate', 'waiting', 'denied', 'unavailable', 'no_minutes'])
  && numbers(value!.rule, ['warmup_minutes', 'window_minutes', 'max_coasting_seconds', 'surge_share', 'surge_seconds', 'min_minutes', 'min_rides', 'change_pct']);
}

const shown = (series: BandSeries) => series.months.filter(month => month.watts !== null);
const minutes = (series: BandSeries) => shown(series).reduce((sum, month) => sum + month.minutes, 0);
/** The fuller of two series: more months with a value, then more minutes behind them. */
const fuller = (a: BandSeries, b: BandSeries) => shown(b).length - shown(a).length || minutes(b) - minutes(a);

/** Heart rates with a month to show, lowest first, whether outdoors, indoors or both. */
export const bandChoices = (data: PowerAtHeartRate) => [...new Set(data.series.map(series => series.bpm))].sort((a, b) => a - b);

/** The band shown first: the one with the most months to compare. */
export const defaultBand = (data: PowerAtHeartRate): number | undefined => [...data.series].sort(fuller)[0]?.bpm;

/** One band's series, outdoor before indoor. */
export const bandSeries = (data: PowerAtHeartRate, bpm: number) => data.series.filter(series => series.bpm === bpm)
 .sort((a, b) => Number(a.setting === 'indoor') - Number(b.setting === 'indoor'));

const monthDate = (month: string) => new Date(`${month}-15T12:00:00`);
export const monthName = (month: string) => monthDate(month).toLocaleDateString(undefined, {month: 'long', year: 'numeric'});
export const monthShort = (month: string) => monthDate(month).toLocaleDateString(undefined, {month: 'short'});

/** What one setting's line says, naming both months so a gap between them is plain. */
export function seriesSentence({setting, bpm, months, change}: BandSeries): string {
 const watts = (month: string | null) => months.find(value => value.month === month)?.watts;
 const where = `At ${bpm} bpm ${setting === 'outdoor' ? 'outdoors' : 'indoors'}`;
 if (!change.first || !change.latest) {
  return `${where}: ${watts(change.first)} W in ${monthName(change.first ?? months[0].month)}, the only month with enough riding so far`;
 }
 const from = `${watts(change.first)} W in ${monthName(change.first)}`;
 const to = `${watts(change.latest)} W in ${monthName(change.latest)}`;
 if (change.status === 'flat') return `${where}, power is about the same: ${from}, ${to}`;
 return `${where}, power went ${change.status} from ${from} to ${to}`;
}

/** The heading: the shown band's fuller setting, or why there is nothing to show. */
export function heartRateFinding(data: PowerAtHeartRate, bpm: number | undefined): string {
 const best = bpm === undefined ? undefined : bandSeries(data, bpm).sort(fuller)[0];
 if (best) return seriesSentence(best);
 return data.left_out.waiting ? 'Older rides still need their watts at each heart rate worked out' : 'Not enough riding with power and heart rate yet';
}

const count = (value: number, text: string, plural = `${text}s`) => `${value} ${value === 1 ? text : plural}`;

/** Rides in these months the chart couldn't use, by reason. */
export function leftOutNotes({left_out: out}: PowerAtHeartRate): string[] {
 const notes: string[] = [];
 if (out.waiting) notes.push(`${count(out.waiting, 'ride')} not worked out yet. Open a ride to add it now.`);
 if (out.no_power_or_heart_rate) notes.push(`${count(out.no_power_or_heart_rate, 'ride')} without measured power and heart rate.`);
 if (out.no_minutes) notes.push(`${count(out.no_minutes, 'ride')} with no steady enough minutes after the warm-up.`);
 if (out.denied) notes.push(`${count(out.denied, 'ride')} Strava didn’t share. Reconnecting Strava lets the app try again.`);
 if (out.unavailable) notes.push(`${count(out.unavailable, 'ride')} whose recording can’t be used.`);
 return notes;
}

/** The chart's watt range in steps of 20 W, at least 40 W tall so a small change doesn't look like a big one. */
export function wattRange(series: BandSeries[]): [number, number] {
 const watts = series.flatMap(item => shown(item).map(month => month.watts!));
 let low = Math.floor((Math.min(...watts) - 5) / 20) * 20;
 let high = Math.ceil((Math.max(...watts) + 5) / 20) * 20;
 if (high - low < 40) { low -= 20; high = Math.max(high, low + 40); }
 return [Math.max(0, low), high];
}
