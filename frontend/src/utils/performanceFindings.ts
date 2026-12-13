import type {Durability, Performance} from '../types/types';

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

export function performanceFindings(data: Performance) {
 const effort = data.power_curve.find(point => point.seconds === 1200) ?? data.power_curve[0];
 const {atl, ctl, tsb} = data.training_load;
 const efficiency = data.hr_vs_power.efficiency_factor;
 return {
  power: effort ? `Your ${effort.duration} best is ${effort.watts} W` : 'No power efforts saved yet',
  durability: durabilityFinding(data.durability),
  load: atl === ctl && atl === 0 ? 'No training load in the current model'
   : atl === ctl ? 'Estimated fitness and fatigue are level'
   : `Estimated ${atl > ctl ? 'fatigue is above fitness' : 'fitness is above fatigue'}`,
  form: `Estimated form is ${signed(tsb)}`,
  efficiency: efficiency === null ? 'No rides with power and heart rate'
   : `Your average efficiency factor is ${efficiency}`,
  weight: data.w_kg === null ? 'Power-to-weight needs FTP and weight' : `Your threshold power is ${data.w_kg} W/kg`,
 };
}
