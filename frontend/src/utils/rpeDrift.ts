// RPE drift (services/rpe_drift.py): each ride's session RPE against its Intensity Factor, and whether the same
// intensity is rated clearly harder lately. The backend does the working; these put it into words.

export type Band = 'easy' | 'steady' | 'hard' | 'very_hard';
export type LeftOutReason = 'no_rpe' | 'no_power' | 'estimated_power' | 'no_ftp';
export type ComparisonStatus = 'harder' | 'same' | 'easier' | 'harder_rides' | 'too_few';

export interface RatedRide {
 id: number;
 name: string;
 date: string;
 rpe: number;
 intensity_factor: number;
 band: Band;
 rolling_rpe: number;
}

export interface Comparison {
 band: Band;
 status: ComparisonStatus;
 recent_rides: number;
 baseline_rides: number;
 recent_rpe: number | null;
 baseline_rpe: number | null;
 recent_if: number | null;
 baseline_if: number | null;
 change: number | null;
}

export interface RpeDrift {
 today: string;
 rides: RatedRide[];
 comparisons: Comparison[];
 left_out: {reason: LeftOutReason; count: number}[];
 considered: number;
 bands: {key: Band; label: string; low: number | null; high: number | null}[];
 chart_days: number;
 window_days: number;
 baseline_days: number;
 rise: number;
 min_rides: number;
 if_tolerance: number;
 how: string;
 rule_confirmed: boolean;
}

export const LEFT_OUT_LABEL: Record<LeftOutReason, string> = {
 no_rpe: 'no RPE logged',
 no_power: 'no power recorded',
 estimated_power: 'power estimated, not measured',
 no_ftp: 'no confirmed FTP',
};

export const weeks = (days: number) => days % 7 === 0 ? `${days / 7} weeks` : `${days} days`;
const one = (value: number) => value.toFixed(1);

export function bandRange(band: RpeDrift['bands'][number]) {
 if (band.low === null) return `IF under ${band.high!.toFixed(2)}`;
 if (band.high === null) return `IF ${band.low.toFixed(2)} or more`;
 return `IF ${band.low.toFixed(2)}–${band.high.toFixed(2)}`;
}

const labelOf = (drift: RpeDrift, band: Band) => drift.bands.find(item => item.key === band)!.label;

// The comparison the heading is about: the clearest rise, else the clearest fall, else the band with the most
// recent rides that could be compared.
export function headlineComparison(drift: RpeDrift): Comparison | undefined {
 const by = (status: ComparisonStatus) => drift.comparisons.filter(item => item.status === status);
 const largest = (items: Comparison[], sign: number) => [...items].sort((a, b) => sign * (b.change! - a.change!))[0];
 return largest(by('harder'), 1) ?? largest(by('easier'), -1)
  ?? [...by('same')].sort((a, b) => b.recent_rides - a.recent_rides)[0];
}

export function rpeDriftFinding(drift: RpeDrift): string {
 if (!drift.rides.length) return 'No rides with an RPE, power and a confirmed FTP yet';
 const recent = weeks(drift.window_days);
 const headline = headlineComparison(drift);
 if (!headline) {
  return drift.comparisons.some(item => item.status === 'harder_rides')
   ? `Your last ${recent} of rides were harder, so a higher RPE is expected`
   : `Not enough rides at the same intensity to compare the last ${recent} with the ${weeks(drift.baseline_days)} before yet`;
 }
 const label = labelOf(drift, headline.band);
 const numbers = `RPE ${one(headline.recent_rpe!)} in the last ${recent}, ${one(headline.baseline_rpe!)} before`;
 if (headline.status === 'harder') return `${label} rides feel harder: ${numbers}`;
 if (headline.status === 'easier') return `${label} rides feel easier: ${numbers}`;
 return `${label} rides feel about the same: ${numbers}`;
}

export function comparisonText(drift: RpeDrift, item: Comparison): string {
 switch (item.status) {
 case 'harder': return `Clearly harder, up ${one(item.change!)}`;
 case 'easier': return `Easier, down ${one(-item.change!)}`;
 case 'same': return item.change === 0 ? 'No change' : `About the same (${item.change! > 0 ? 'up' : 'down'} ${one(Math.abs(item.change!))})`;
 case 'harder_rides': return `Not compared: recent rides were harder (IF ${item.recent_if!.toFixed(2)} against ${item.baseline_if!.toFixed(2)})`;
 case 'too_few': return `Not compared: needs ${drift.min_rides} rated rides in each period`;
 }
}

export function leftOutSummary(drift: RpeDrift): string | null {
 const total = drift.left_out.reduce((sum, item) => sum + item.count, 0);
 if (!total) return null;
 const parts = drift.left_out.map(item => `${item.count} with ${LEFT_OUT_LABEL[item.reason]}`);
 return `${total} of ${drift.considered} rides in the last ${weeks(drift.chart_days)} are left out: ${parts.join(', ')}.`;
}
