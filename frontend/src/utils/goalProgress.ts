// Words for a rider's goal and their progress toward it: the chart's finding-led heading, values with units,
// and the rate needed against the current rate.
import type {GoalMetric, GoalProgress} from '../api/goals';

export const METRIC_LABEL: Record<GoalMetric, string> = {ftp: 'FTP', wkg: 'W/kg', cp: 'Critical power'};

export const shortDate = (iso: string) =>
 new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {day: 'numeric', month: 'short', year: 'numeric'});

export function formatGoalValue(metric: GoalMetric, value: number) {
 return metric === 'wkg' ? `${value.toFixed(2)} W/kg` : `${Math.round(value)} W`;
}

// "+3.2 W a month", "−0.05 W/kg a month", "no change a month".
export function formatRate(metric: GoalMetric, perMonth: number) {
 const size = metric === 'wkg' ? Math.abs(perMonth).toFixed(2) : String(Math.round(Math.abs(perMonth) * 10) / 10);
 if (Number(size) === 0) return 'no change a month';
 return `${perMonth > 0 ? '+' : '−'}${size} ${metric === 'wkg' ? 'W/kg' : 'W'} a month`;
}

// The subject of a sentence: "FTP", "W/kg", "critical power".
const subject = (metric: GoalMetric) => metric === 'cp' ? 'critical power' : METRIC_LABEL[metric];
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function goalFinding(progress: GoalProgress, day: (iso: string) => string = shortDate) {
 const {goal, current, trend} = progress;
 const name = subject(goal.metric);
 const target = formatGoalValue(goal.metric, goal.target);
 const by = day(goal.target_date);
 switch (progress.status) {
  case 'reached':
   // Reached counts values up to the target date, so today's value may have dropped back since.
   return current !== null && current >= goal.target
    ? `Goal reached: ${name} is ${formatGoalValue(goal.metric, current)}, at or past the ${target} target`
    : `Goal reached: ${name} met the ${target} target by ${by}`;
  case 'missed':
   return `The target date passed before ${name} reached ${target}`;
  case 'on_track':
   return `On track: at the current rate ${name} reaches ${formatGoalValue(goal.metric, trend!.projected)} by ${by}, past the ${target} target`;
  case 'behind':
   return `Behind: at the current rate ${name} reaches ${formatGoalValue(goal.metric, trend!.projected)} by ${by}, short of ${target}`;
  case 'too_little_data':
   return `${capital(name)}: too little data yet to say if it reaches ${target} by ${by}`;
  case 'no_consent':
   return `Progress toward ${target} needs training data consent`;
 }
}

// The axis range for the chart: the values, the target and the projection, with a little room around them.
export function valueRange(metric: GoalMetric, values: number[]) {
 const step = metric === 'wkg' ? 0.25 : 10;
 const low = Math.floor((Math.min(...values) - step / 2) / step) * step;
 const high = Math.ceil((Math.max(...values) + step / 2) / step) * step;
 return {low: Math.max(0, low), high};
}
