import type {KeySessionStatus, WeeklySummary} from '../api/weeklySummary';
import {METRIC_LABEL, perKg} from './goalProgress';

export function hoursAndMinutes(minutes: number) {
 const whole = Math.floor(Math.round(minutes) / 60);
 const rest = Math.round(minutes) % 60;
 return whole ? `${whole}h ${String(rest).padStart(2, '0')}m` : `${rest} min`;
}

// The summary's answer first: hours and load ridden against the plan, as in the email.
export function weekHeadline(summary: WeeklySummary) {
 const ridden = `You rode ${hoursAndMinutes(summary.ridden_minutes)}`;
 return summary.planned_minutes
  ? `${ridden} of ${hoursAndMinutes(summary.planned_minutes)} planned, for a training load of ${summary.done_load} of ${summary.planned_load}.`
  : `${ridden}, for a training load of ${summary.done_load}. Nothing was planned.`;
}

export function fitnessLine(fitness: WeeklySummary['fitness']) {
 if (!fitness) return '';
 const change = fitness.change > 0 ? `+${fitness.change}` : `${fitness.change}`;
 return `Fitness went from ${fitness.start} to ${fitness.end} (${change}).`;
}

export const SESSION_STATUS: Record<KeySessionStatus, string> = {done: 'Done', marked_done: 'Marked done', missed: 'Missed'};

const DURATIONS: Record<number, string> = {5: '5 s', 60: '1 min', 300: '5 min', 1200: '20 min', 3600: '60 min'};
export const durationName = (seconds: number) => DURATIONS[seconds] ?? `${seconds} s`;

export function goalLine(goal: NonNullable<WeeklySummary['goal']>, day: (iso: string) => string) {
 const unit = perKg(goal.metric) ? ' W/kg' : ' W';
 const name = METRIC_LABEL[goal.metric];
 const status: Record<string, string> = {reached: 'reached', missed: 'missed', on_track: 'on track', behind: 'behind',
  too_little_data: 'too little data to judge yet', no_consent: 'needs training data consent'};
 const now = goal.current == null ? '' : ` You're at ${goal.current}${unit}.`;
 return `${name} ${goal.target}${unit} by ${day(goal.target_date)}, ${status[goal.status] ?? goal.status}.${now}`;
}

// ISO dates are the rider's own calendar days: read them as local dates, never as UTC midnight.
export function localDate(iso: string) {
 const [year, month, day] = iso.split('-').map(Number);
 return new Date(year, month - 1, day);
}
