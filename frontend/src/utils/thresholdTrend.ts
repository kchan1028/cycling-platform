// Words for the threshold and capacity chart on Training analysis: its finding heading, the W/kg
// sentence and why a month has no critical power. The values come from the server (threshold_trend).
import {parseDateKey} from './calendarDates';

export interface TrendMonth {
 date: string;
 status: 'estimated' | 'tested' | 'insufficient_efforts' | 'poor_fit';
 efforts: number;
 cp_watts: number | null;
 w_prime_joules: number | null;
 ftp: number | null;
 wkg: number | null;
}

export interface WkgChange {
 since: string;
 from: number;
 to: number;
 watts_part: number;
 weight_part: number;
 driver: 'steady' | 'watts' | 'weight' | 'both';
}

export interface ThresholdTrend {
 months: TrendMonth[];
 ftp_changes: {date: string; from: number; to: number}[];
 wkg_change: WkgChange | null;
 a_race: {date: string; title: string | null} | null;
 goal: {metric: string; target: number; target_date: string} | null;
}

// Changes smaller than these read as steady in the heading.
const CP_STEADY_WATTS = 3;
const W_PRIME_STEADY_KJ = 1;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
 'November', 'December'];
export const monthName = (date: string) => MONTHS[parseDateKey(date).getMonth()];
export const shortDate = (date: string) => `${parseDateKey(date).getDate()} ${monthName(date).slice(0, 3)}`;
export const kilojoules = (joules: number) => (joules / 1000).toFixed(1);

export function thresholdFinding(trend: ThresholdTrend): string {
 const fits = trend.months.filter(month => month.cp_watts !== null);
 if (!fits.length) return 'No reliable critical power fit in the last 12 months';
 const first = fits[0], last = fits[fits.length - 1];
 if (fits.length === 1) return `Critical power ${Math.round(first.cp_watts!)} W in ${monthName(first.date)}, the only month with a reliable fit`;
 // "since June" only when the last fit is today's; otherwise name the span the fits cover.
 const current = last === trend.months[trend.months.length - 1];
 const span = current ? `since ${monthName(first.date)}` : `from ${monthName(first.date)} to ${monthName(last.date)}`;
 const cp = Math.round(last.cp_watts! - first.cp_watts!);
 const cpText = Math.abs(cp) < CP_STEADY_WATTS ? `Critical power steady at ${Math.round(last.cp_watts!)} W ${span}`
  : `Critical power ${cp > 0 ? 'up' : 'down'} ${Math.abs(cp)} W ${span}`;
 const capacity = (last.w_prime_joules! - first.w_prime_joules!) / 1000;
 const capacityText = Math.abs(capacity) < W_PRIME_STEADY_KJ ? 'W′ flat'
  : `W′ ${capacity > 0 ? 'up' : 'down'} ${Math.abs(capacity).toFixed(1)} kJ`;
 return `${cpText}; ${capacityText}`;
}

export function wkgSentence(change: WkgChange | null): string | null {
 if (!change) return null;
 const since = monthName(change.since);
 if (change.driver === 'steady') return `W/kg steady at ${change.to.toFixed(2)} since ${since}.`;
 const total = change.to - change.from;
 const watts = change.watts_part > 0 ? 'more watts' : 'fewer watts';
 const weight = change.weight_part > 0 ? 'lower weight' : 'higher weight';
 const reason = change.driver === 'both' ? `${watts} and ${weight}` : change.driver === 'watts' ? watts : weight;
 return `W/kg ${total > 0 ? 'up' : 'down'} ${Math.abs(total).toFixed(2)} since ${since} (${change.from.toFixed(2)} to ${change.to.toFixed(2)}), from ${reason}.`;
}

/** Why a month has no critical power, or null when it has one. */
export function gapReason(month: TrendMonth): string | null {
 if (month.cp_watts !== null) return null;
 if (month.status === 'poor_fit') return 'efforts don’t fit a reliable curve';
 return month.efforts ? 'too few effort lengths' : 'no hard efforts';
}

/** "August, September (no hard efforts); October (too few effort lengths)": the gaps grouped by reason. */
export function gapSummary(months: TrendMonth[]): string | null {
 const byReason = new Map<string, string[]>();
 for (const month of months) {
  const reason = gapReason(month);
  if (reason) byReason.set(reason, [...(byReason.get(reason) ?? []), monthName(month.date)]);
 }
 if (!byReason.size) return null;
 return [...byReason].map(([reason, names]) => `${names.join(', ')} (${reason})`).join('; ');
}

export const GOAL_ON_CHART: Record<string, 'watts' | 'wkg'> = {ftp: 'watts', cp: 'watts', wkg: 'wkg'};
