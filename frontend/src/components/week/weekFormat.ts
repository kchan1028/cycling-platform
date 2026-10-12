import type {PlanSession, Provenance} from '../../types/types';

// Display helpers for the weekly plan. Coaching decisions live in the backend
// (training.services.coaching); these only format what it returns.

export function formatMinutes(total: number) {
 const h = Math.floor(total / 60), m = total % 60;
 return h ? `${h}h${m ? ` ${String(m).padStart(2, '0')}m` : ''}` : `${m}m`;
}

const parse = (key: string) => {
 const [y, m, d] = key.split('-').map(Number);
 return new Date(y, m - 1, d);
};

export function shortDate(key: string) {
 return parse(key).toLocaleDateString('en-US', {month: 'short', day: 'numeric'});
}

export function weekRange(start: string, end: string) {
 const a = parse(start), b = parse(end);
 const month = (date: Date) => date.toLocaleDateString('en-US', {month: 'short'});
 return a.getMonth() === b.getMonth() ? `${month(a)} ${a.getDate()}–${b.getDate()}` : `${month(a)} ${a.getDate()} – ${month(b)} ${b.getDate()}`;
}

export function addDays(key: string, days: number) {
 const date = parse(key);
 date.setDate(date.getDate() + days);
 return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export const shiftWeek = (start: string, weeks: number) => addDays(start, 7 * weeks);

export const PROVENANCE: Record<Provenance, {label: string; title: string}> = {
 strava: {label: 'Strava', title: 'As reported by Strava'},
 calculated: {label: 'Calculated', title: 'Calculated by SurgeIQ Lab from your Strava data'},
 coach: {label: 'Coach', title: 'Coach interpretation of the data'},
};

export const REPLACE_OPTIONS: {value: string; label: string}[] = [
 {value: 'recovery', label: 'Recovery spin'}, {value: 'endurance', label: 'Endurance'},
 {value: 'endurance_cadence', label: 'Endurance + cadence drills'}, {value: 'long_controlled', label: 'Group / long ride (controlled)'},
 {value: 'tempo', label: 'Tempo'}, {value: 'sweet_spot', label: 'Sweet spot'}, {value: 'threshold', label: 'Threshold'},
 {value: 'vo2', label: 'VO2max'},
];

const DURATION_TYPES = ['recovery', 'endurance', 'endurance_cadence', 'long_controlled'];
const REPS_TYPES = ['endurance_cadence', 'tempo', 'sweet_spot', 'threshold', 'vo2'];

// Which edit controls a session offers (mirrors training.services.coaching.persist.adjust).
export function editOptions(session: PlanSession) {
 const type = session.session_type || '';
 const strength = session.workout_type === 'Strength';
 const rest = type === 'rest';
 return {
  duration: DURATION_TYPES.includes(type),
  reps: REPS_TYPES.includes(type),
  intensity: !strength && !rest,
  replace: !strength,
  rest: !strength && !rest,
 };
}

export function sessionLine(session: PlanSession) {
 if (session.status === 'rest') return 'Rest';
 return [formatMinutes(session.duration_minutes), session.guidance.summary].filter(Boolean).join(' · ');
}
