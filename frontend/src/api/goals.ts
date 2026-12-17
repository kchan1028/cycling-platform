import {apiFetch, API_BASE} from './index';

// p<seconds> is the best power over a power profile duration and w<seconds> the same in W/kg.
export type GoalMetric = 'ftp' | 'wkg' | 'cp' | 'p5' | 'p60' | 'p300' | 'p1200' | 'w5' | 'w60' | 'w300' | 'w1200';
export type GoalStatus = 'no_consent' | 'reached' | 'missed' | 'too_little_data' | 'on_track' | 'behind';

export interface Goal {
 metric: GoalMetric; target: number; target_date: string;
 set_by: 'you' | 'athlete' | 'coach' | null;   // from the viewer's side
 updated_at: string;
 revision: string;   // sent back with a change, so one made from an older copy is refused
}
// The rider's value at the end of each of the last 11 months, then today (null where nothing is known).
export interface GoalPoint {date: string; value: number | null}
export interface GoalTrend {per_month: number; projected: number; since: string; points: number}
export type GoalState = {goal: null; today: string} | {
 goal: Goal; today: string; note: CoachExplanation | null; status: GoalStatus; reason: 'unconfirmed' | 'few_points' | null;
 points: GoalPoint[]; current: number | null; trend: GoalTrend | null; needed_per_month: number | null;
};
export type GoalProgress = Extract<GoalState, {status: GoalStatus}>;
export interface GoalInput {metric: GoalMetric; target: number; target_date: string}

// A coach's short note on the goal or the power profile limiter, with who wrote it (null once that account is gone) and when.
export interface CoachExplanation {body: string; by: string | null; by_you: boolean; updated_at: string}
export type CoachExplanationTopic = 'goal' | 'limiter';

// An active coach saves the note (a blank body removes it), against the version the form opened on and, for the
// goal note, the goal's revision then.
export const saveCoachExplanation = (athleteId: number, topic: CoachExplanationTopic, body: string, expectedUpdatedAt: string | null,
 goalRevision?: string) =>
 apiFetch(`${API_BASE}/coach/athletes/${encodeURIComponent(athleteId)}/notes/${topic}/`, {method: 'PUT',
  headers: {'Content-Type': 'application/json'}, body: JSON.stringify({body, expected_updated_at: expectedUpdatedAt, goal_revision: goalRevision ?? null})})
  .then(r => r.json()).then((reply: {note?: CoachExplanation | null}) => {
   if (!reply || !('note' in reply)) throw new Error('The server sent an unexpected reply.');
   return reply.note ?? null;
  });

const url = (athleteId?: number) => athleteId === undefined ? `${API_BASE}/goal/`
 : `${API_BASE}/coach/athletes/${encodeURIComponent(athleteId)}/goal/`;

function asState(reply: unknown): GoalState {
 const data = reply as GoalState | null;
 if (!data || typeof data.today !== 'string' || !('goal' in data)) throw new Error('The server sent an unexpected reply.');
 return data;
}

export const getGoal = (athleteId?: number) => apiFetch(url(athleteId)).then(r => r.json()).then(asState);
export const saveGoal = (input: GoalInput, revision: string | null, athleteId?: number) =>
 apiFetch(url(athleteId), {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({...input, revision})})
  .then(r => r.json()).then(asState);
export const removeGoal = (revision: string, athleteId?: number) =>
 apiFetch(`${url(athleteId)}?revision=${encodeURIComponent(revision)}`, {method: 'DELETE'}).then(r => r.json()).then(asState);

// A goal suggested for the power profile's limiter (nothing is saved), or why there's none.
export interface GoalSuggestion extends GoalInput {limiter: number; best: number; gain_pct: number; trend_per_month: number | null; basis: string;
 // How the target was worked out, with this rider's numbers, and whether the owner has confirmed the rule.
 how?: string; rule_confirmed?: boolean}
export interface GoalSuggestionReply {suggestion: GoalSuggestion | null; reason: string | null}

export const getGoalSuggestion = (athleteId?: number): Promise<GoalSuggestionReply> =>
 apiFetch(`${url(athleteId)}suggestion/`).then(r => r.json()).then(reply => {
  if (!reply || !('suggestion' in reply)) throw new Error('The server sent an unexpected reply.');
  return reply;
 });

// A goal that was removed or replaced, as it stood when it closed. closed_early: not reached and closed on or
// before the target date (always so for on_track and behind).
export type PastGoalOutcome = 'reached' | 'missed' | 'on_track' | 'behind' | 'too_little_data';
export interface PastGoal extends GoalInput {
 id: number;
 set_by: Goal['set_by']; set_at: string;
 closed_by: Goal['set_by']; closed_at: string;
 closed_on: string;   // the rider's local date it closed, which the outcome was judged on
 closing: 'replaced' | 'removed';
 outcome: PastGoalOutcome; closed_early: boolean;
 last_value: number | null;   // the rider's value on the day it closed
}
// goals is null, with reason 'no_consent', for a coach whose athlete hasn't given training data consent.
export interface PastGoalsReply {goals: PastGoal[] | null; reason: 'no_consent' | null}

export const getPastGoals = (athleteId?: number): Promise<PastGoalsReply> =>
 apiFetch(`${url(athleteId)}history/`).then(r => r.json()).then(reply => {
  if (!reply || !('goals' in reply)) throw new Error('The server sent an unexpected reply.');
  return reply;
 });
export const deletePastGoal = (id: number) =>
 apiFetch(`${API_BASE}/goal/history/${encodeURIComponent(id)}/`, {method: 'DELETE'}).then(() => undefined);
