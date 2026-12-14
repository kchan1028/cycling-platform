import type {Durability, Performance, PeriodComparison, PeriodValue} from '../types/types';

function signed(value: number): string {
 return value > 0 ? `+${value}` : String(value);
}

function durabilityFinding(durability: Durability): string {
 const level = durability.levels.filter(entry => entry.efforts.length > 0)
  .reduce<Durability['levels'][number] | undefined>((highest, entry) =>
   !highest || entry.kj > highest.kj ? entry : highest, undefined);
 if (!level) return 'No saved power effort after 1,000 kJ yet';

 const effort = level.efforts.reduce((longest, entry) => entry.seconds > longest.seconds ? entry : longest);
 const work = level.kj.toLocaleString('en-US');
 if (effort.retention_pct === null) return `${effort.watts} W for ${effort.duration} after ${work} kJ`;
 return `${effort.retention_pct}% of your ${effort.duration} best after ${work} kJ`;
}

// How a recent average moved against the period before, e.g. "up 0.04 on the previous 28 days".
function change(current: number, previous: number, days: number, digits: number): string {
 const difference = Number((current - previous).toFixed(digits));
 if (difference === 0) return `level with the previous ${days} days`;
 return `${difference > 0 ? 'up' : 'down'} ${Math.abs(difference)} on the previous ${days} days`;
}

function periodFinding(period: {current: PeriodValue; previous: PeriodValue}, days: number, digits: number,
 named: (value: number) => string): string | null {
 const {current, previous} = period;
 if (current.value === null) return null;
 if (previous.value === null) return `${named(current.value)} over the last ${days} days`;
 return `${named(current.value)}, ${change(current.value, previous.value, days, digits)}`;
}

export function comparisonFindings(comparison: PeriodComparison | undefined) {
 if (!comparison) return {efficiency: null, cadence: null, form: null};
 const {days, form} = comparison;
 const formChange = Number((form.current - form.previous).toFixed(1));
 return {
  efficiency: periodFinding(comparison.efficiency, days, 2, value => `Your efficiency factor is ${value}`),
  cadence: periodFinding(comparison.cadence, days, 1, value => `You averaged ${value} RPM`),
  form: formChange === 0 ? `Form is level with ${days} days ago`
   : `Form is ${formChange > 0 ? 'up' : 'down'} ${Math.abs(formChange)} on ${days} days ago`,
 };
}

export function performanceFindings(data: Performance) {
 const effort = data.power_curve.find(point => point.seconds === 1200) ?? data.power_curve[0];
 const {atl, ctl, tsb} = data.training_load;
 const efficiency = data.hr_vs_power.efficiency_factor;
 const recent = comparisonFindings(data.period_comparison);
 return {
  power: effort ? `Your ${effort.duration} best is ${effort.watts} W` : 'No power efforts saved yet',
  durability: durabilityFinding(data.durability),
  load: atl === ctl && atl === 0 ? 'No training load in the current model'
   : atl === ctl ? 'Estimated fitness and fatigue are level'
   : `Estimated ${atl > ctl ? 'fatigue is above fitness' : 'fitness is above fatigue'}`,
  form: `Estimated form is ${signed(tsb)}`,
  efficiency: recent.efficiency ?? (efficiency === null ? 'No rides with power and heart rate'
   : `Your average efficiency factor is ${efficiency}`),
  cadence: recent.cadence ?? (data.cadence.avg_rpm === null ? 'No cadence recorded yet' : `You averaged ${data.cadence.avg_rpm} RPM`),
  weight: data.w_kg === null ? 'Power-to-weight needs FTP and weight' : `Your threshold power is ${data.w_kg} W/kg`,
 };
}
