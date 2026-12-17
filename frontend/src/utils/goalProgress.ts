// Words for a rider's goal and their progress toward it: the chart's finding-led heading, values with units,
// and the rate needed against the current rate.
import type {GoalInput, GoalMetric, GoalProgress, GoalStatus, PastGoal} from '../api/goals';

export const METRIC_LABEL: Record<GoalMetric, string> = {
 ftp: 'FTP', wkg: 'W/kg', cp: 'Critical power',
 p5: 'Best 5 s power', p60: 'Best 1 min power', p300: 'Best 5 min power', p1200: 'Best 20 min power',
 w5: 'Best 5 s W/kg', w60: 'Best 1 min W/kg', w300: 'Best 5 min W/kg', w1200: 'Best 20 min W/kg',
};

// The lowest and highest target the server accepts for each measure.
export const TARGET_LIMITS: Record<GoalMetric, [number, number]> = {
 ftp: [50, 800], wkg: [0.5, 10], cp: [50, 800],
 p5: [100, 2500], p60: [50, 1500], p300: [50, 800], p1200: [50, 800],
 w5: [1, 30], w60: [0.5, 20], w300: [0.5, 10], w1200: [0.5, 10],
};

// Whether the measure is in W/kg (W/kg itself and the best W/kg for a duration), else watts.
export const perKg = (metric: GoalMetric) => metric === 'wkg' || metric.startsWith('w');
// Whether the measure is the best power for a power profile duration.
export const isBestPower = (metric: GoalMetric) => /^[pw]\d+$/.test(metric);

export const shortDate = (iso: string) =>
 new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, {day: 'numeric', month: 'short', year: 'numeric'});

export function formatGoalValue(metric: GoalMetric, value: number) {
 return perKg(metric) ? `${value.toFixed(2)} W/kg` : `${Math.round(value)} W`;
}

// "+3.2 W a month", "−0.05 W/kg a month", "no change a month".
export function formatRate(metric: GoalMetric, perMonth: number) {
 const size = perKg(metric) ? Math.abs(perMonth).toFixed(2) : String(Math.round(Math.abs(perMonth) * 10) / 10);
 if (Number(size) === 0) return 'no change a month';
 return `${perMonth > 0 ? '+' : '−'}${size} ${perKg(metric) ? 'W/kg' : 'W'} a month`;
}

// The subject of a sentence: "FTP", "W/kg", "critical power", "best 5 min power".
const subject = (metric: GoalMetric) => metric === 'cp' || isBestPower(metric) ? METRIC_LABEL[metric].toLowerCase().replace('w/kg', 'W/kg') : METRIC_LABEL[metric];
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
 const step = perKg(metric) ? 0.25 : 10;
 const low = Math.floor((Math.min(...values) - step / 2) / step) * step;
 const high = Math.ceil((Math.max(...values) + step / 2) / step) * step;
 return {low: Math.max(0, low), high};
}

// "Best 5 s W/kg of 13.24 W/kg by 10 Mar 2027": a goal in one line, for the suggestion and the replace question.
export const goalLine = (goal: GoalInput, day: (iso: string) => string = shortDate) =>
 `${METRIC_LABEL[goal.metric]} of ${formatGoalValue(goal.metric, goal.target)} by ${day(goal.target_date)}`;

// The status in a word or two, for the coach's team table.
export const GOAL_STATUS_LABEL: Record<GoalStatus, string> = {
 on_track: 'On track', behind: 'Behind', reached: 'Reached', missed: 'Missed',
 too_little_data: 'Too little data to judge', no_consent: 'Needs training data consent',
};

// How a past goal stood when it closed, in a few words.
export function pastGoalOutcome(past: PastGoal) {
 if (past.outcome === 'reached') return 'Reached';
 if (past.outcome === 'missed') return 'Missed';
 if (past.outcome === 'too_little_data') return 'Too little data to judge';
 return past.outcome === 'on_track' ? 'Closed early, on track' : 'Closed early, behind';
}
