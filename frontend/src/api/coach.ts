import type {CanonicalStructure, FtpProposal, RideFeedbackNote, SeasonPlan, WeekSuggestion, Workout} from '../types/types';
import {apiFetch, API_BASE} from './index';
import type {GoalMetric, GoalStatus} from './goals';
import type {PowerProfilePeriod, PowerProfileType} from './performance';

export function getCoachedAthletes() {
 return apiFetch(API_BASE + '/coach/athletes/').then(r => r.json());
}

export function addCoachedAthlete(email: string) {
 return apiFetch(API_BASE + '/coach/athletes/', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({email}),
 }).then(r => r.json());
}

export function removeCoachedAthlete(athleteId: number) {
 return apiFetch(API_BASE + '/coach/athletes/' + athleteId + '/', {method: 'DELETE'});
}

export function getCoachedAthleteWorkouts(athleteId: number) {
 return apiFetch(API_BASE + '/coach/athletes/' + athleteId + '/workouts/').then(r => r.json());
}

export function applyCoachedWeekSuggestions(athleteId: number, keys: string[]): Promise<{
 applied: string[]; skipped: string[]; suggestions: WeekSuggestion[]; workouts: Workout[];
}> {
 return apiFetch(`${API_BASE}/coach/athletes/${athleteId}/suggestions/apply/`, {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({keys}),
 }).then(r => r.json());
}

export function assignTrainingPlan(athleteId: number, groupKey: string, weekStart?: string) {
 return apiFetch(API_BASE + '/coach/athletes/' + athleteId + '/assign-plan/', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({group_key: groupKey, ...(weekStart ? {week_start: weekStart} : {})}),
 }).then(r => r.json());
}

export function getCoachTemplates() {
 return apiFetch(API_BASE + '/coach/templates/').then(r => r.json());
}

export interface NewTemplateItem {
 day_offset: number;
 title: string;
 workout_type: string;
 duration_minutes: number;
 target_intensity: number;
 notes?: string;
 structure?: CanonicalStructure | null;
}

export function createCoachTemplate(name: string, description: string, items: NewTemplateItem[]) {
 return apiFetch(API_BASE + '/coach/templates/', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({name, description, items}),
 }).then(r => r.json());
}

export function deleteCoachTemplate(groupId: number) {
 return apiFetch(API_BASE + '/coach/templates/' + groupId + '/', {method: 'DELETE'});
}

export function publishDraftPlan(athleteId: number) {
 return apiFetch(API_BASE + '/coach/athletes/' + athleteId + '/publish-drafts/', {method: 'POST'}).then(r => r.json());
}

export function deleteDraftWorkout(athleteId: number, workoutId: number) {
 return apiFetch(API_BASE + '/coach/athletes/' + athleteId + '/workouts/' + workoutId + '/', {method: 'DELETE'});
}

// Coach side: invitations athletes haven't accepted yet (name only).
export function getCoachInvitations(): Promise<{id: number; athlete_id: number; name: string}[]> {
 return apiFetch(API_BASE + '/coach/invitations/').then(r => r.json());
}

// Athlete side: coach invitations and current coaches.
export interface CoachLink {id: number; coach_name: string}
export function getMyCoaches(): Promise<{invitations: CoachLink[]; coaches: CoachLink[]}> {
 return apiFetch(API_BASE + '/my-coaches/').then(r => r.json());
}
export function acceptCoachInvitation(linkId: number) {
 return apiFetch(API_BASE + '/my-coaches/' + linkId + '/', {method: 'POST'}).then(r => r.json());
}
// Declines a pending invitation or removes an existing coach.
export function removeCoachLink(linkId: number) {
 return apiFetch(API_BASE + '/my-coaches/' + linkId + '/', {method: 'DELETE'});
}

export interface RosterSession {id: number; date: string; name: string; workout_type: string; duration_minutes: number;
 status: 'completed' | 'missed' | 'planned' | 'draft' | 'rest' | 'moved_out'; from_coach: boolean; changes: string[];
 ride_id?: number | null;
 // How the athlete said it felt (RPE 1-10 and a comment); null without consent or a rating.
 feel?: {rpe: number | null; comment: string} | null}
export interface CheckInFlag {kind: 'sick' | 'injured' | 'resting_hr' | 'hrv' | 'sleep' | 'soreness'; message: string}
export interface RosterAthlete {athlete: {id: number; name: string; label?: string}; sessions: RosterSession[];
 // Sustained changes in the athlete's daily check-ins.
 check_in_flags?: CheckInFlag[];
 // An FTP from a ridden test the athlete sent for approval, beside the FTP the plan uses now.
 ftp_proposal?: (FtpProposal & {current_ftp: number | null}) | null;
 // Sessions the athlete rated this week that aren't linked to a planned session.
 other_rated?: {id: number; date: string; name: string; sport_type: string; ride_id: number | null;
  feel: {rpe: number | null; comment: string} | null}[];
 totals: {completed: number; missed: number; planned: number; drafts: number; changed: number}}

// Each active athlete's week: completed, missed, still planned, and coach sessions they changed.
export function getCoachRoster(start?: string): Promise<{week_start: string; week_end: string; athletes: RosterAthlete[]}> {
 return apiFetch(API_BASE + '/coach/roster/' + (start ? `?start=${start}` : '')).then(r => r.json());
}

// A coached athlete's recent rides, each with every coach's feedback.
export interface CoachedRide {id: number; name: string; sport_type: string; started_at: string; duration_seconds: number;
 distance_km: number; avg_power: number | null; normalized_power: number | null; training_load: number; feedback: RideFeedbackNote[];
 has_page?: boolean}
export function getCoachedAthleteRides(athleteId: number): Promise<CoachedRide[]> {
 return apiFetch(`${API_BASE}/coach/athletes/${athleteId}/rides/`).then(r => r.json());
}
const feedbackUrl = (athleteId: number, rideId: number, noteId?: number) =>
 `${API_BASE}/coach/athletes/${athleteId}/rides/${rideId}/feedback/${noteId ? noteId + '/' : ''}`;
export function addRideFeedback(athleteId: number, rideId: number, body: string): Promise<RideFeedbackNote> {
 return apiFetch(feedbackUrl(athleteId, rideId), {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({body})}).then(r => r.json());
}
export function updateRideFeedback(athleteId: number, rideId: number, noteId: number, body: string): Promise<RideFeedbackNote> {
 return apiFetch(feedbackUrl(athleteId, rideId, noteId), {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({body})}).then(r => r.json());
}
export function deleteRideFeedback(athleteId: number, rideId: number, noteId: number) {
 return apiFetch(feedbackUrl(athleteId, rideId, noteId), {method: 'DELETE'});
}

// Assign one plan to several athletes: preview what it adds, replaces and keeps, then publish.
export interface PlanPreviewSession {id?: number; date: string; name: string; workout_type: string; duration_minutes: number; changes?: string[]}
export interface PlanPreviewAthlete {athlete: {id: number; name: string; label?: string}; add: PlanPreviewSession[]; replace: PlanPreviewSession[];
 keep_edited: PlanPreviewSession[]; keep_completed: PlanPreviewSession[]; keep_other: PlanPreviewSession[]}
export interface PlanPreview {plan: {key: string; name: string}; start: string; end: string; preview_token: string; athletes: PlanPreviewAthlete[]}
export interface PlanPublishResult {plan: {key: string; name: string}; start: string; end: string; wahoo_removals_failed: number;
 athletes: {athlete: {id: number; name: string; label?: string}; added: number; replaced: number; kept_edited: number; kept_completed: number}[]}
export interface PlanAssignment {group_key: string; week_start: string; athlete_ids: number[]}

const postJson = (url: string, body: unknown) =>
 apiFetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}).then(r => r.json());

export function previewPlanAssignment(assignment: PlanAssignment): Promise<PlanPreview> {
 return postJson(`${API_BASE}/coach/plan-assignments/preview/`, assignment);
}
export function publishPlanAssignment(assignment: PlanAssignment, previewToken: string, replaceEditedIds: number[]): Promise<PlanPublishResult> {
 return postJson(`${API_BASE}/coach/plan-assignments/`, {...assignment, preview_token: previewToken, replace_edited_ids: replaceEditedIds});
}

export interface TeamWorkoutQuality {
 counts: {on_plan: number; partly: number; off_plan: number};
 under_target: {workout_id: number; workout: string; date: string; ride_id: number;
  metric: 'power' | 'heart_rate'; below_percent: number}[];
}

// The athlete's goal with its status, as on their goal panel.
export interface TeamGoal {metric: GoalMetric; target: number; target_date: string; status: Exclude<GoalStatus, 'no_consent'>}
// The latest 90-day block of the athlete's power profile, limiters weakest first.
export type TeamPowerProfile =
 | {judged: true; type: PowerProfileType; type_label: string; limiters: {seconds: number; duration: string}[]}
 | {judged: false; reason: NonNullable<PowerProfilePeriod['reason']>};

export interface TeamRow {
 athlete: {id: number; name: string; label: string};
 compliance: {completed: number; planned: number};
 workout_quality: TeamWorkoutQuality | null;
 next_a_race: {title: string; date: string} | null;
 consent: boolean;
 // Null without the athlete's health-data consent.
 performance: {hours: number; fitness: number | null; fatigue: number | null; form: number | null;
  best_20min_watts: number | null; best_20min_wkg: number | null} | null;
 // Null without consent too; with it, goal is null only when the athlete has none.
 goal: TeamGoal | null;
 power_profile: TeamPowerProfile | null;
}

// The coach's active athletes side by side over the last `weeks` weeks.
export function getTeamReport(weeks: number): Promise<{weeks: number; athletes: TeamRow[]}> {
 return apiFetch(`${API_BASE}/coach/team/?weeks=${weeks}`).then(r => r.json());
}

// An athlete's season plan for their coach.
export function getCoachSeasonPlan(athleteId: number): Promise<SeasonPlan> {
 return apiFetch(`${API_BASE}/coach/athletes/${athleteId}/season-plan/`).then(r => r.json());
}

// Sets a week's target time in the athlete's season plan (hours null clears it).
export function setCoachWeekTarget(athleteId: number, weekStart: string, hours: number | null): Promise<SeasonPlan> {
 return apiFetch(`${API_BASE}/coach/athletes/${athleteId}/season-plan/`, {
  method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({week_start: weekStart, hours}),
 }).then(r => r.json());
}

// A coach's private profile of one athlete; the athlete never sees it.
export interface AthleteProfile {goals: string; limiters: string; injury_history: string; notes: string; updated_at: string | null}

export function getAthleteProfile(athleteId: number): Promise<AthleteProfile> {
 return apiFetch(`${API_BASE}/coach/athletes/${athleteId}/profile/`).then(r => r.json());
}

// expected_updated_at: the version the form loaded; a 409 means another window saved first.
export function saveAthleteProfile(athleteId: number, profile: Omit<AthleteProfile, 'updated_at'>, expectedUpdatedAt: string | null): Promise<AthleteProfile> {
 return apiFetch(`${API_BASE}/coach/athletes/${athleteId}/profile/`, {
  method: 'PUT',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({goals: profile.goals, limiters: profile.limiters, injury_history: profile.injury_history,
   notes: profile.notes, expected_updated_at: expectedUpdatedAt}),
 }).then(r => r.json());
}

// Approve (the FTP becomes the athlete's plan FTP) or decline the FTP their test points to.
export function decideFtpProposal(athleteId: number, approve: boolean, proposalId: string): Promise<{approved: boolean; ftp: number | null}> {
 return apiFetch(`${API_BASE}/coach/athletes/${athleteId}/ftp-proposal/`, {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({approve, proposal_id: proposalId}),
 }).then(r => r.json());
}

// The coach's follow-up queue: check-in flags and missed or below-target key sessions, by athlete.
export type FollowUpItem = {
 key: string;
 kind: 'check_in' | 'missed' | 'below_target';
 date: string;
 text: string;
 ride_id: number | null;
 // When this coach marked it reviewed; null while it is open.
 reviewed_at: string | null;
};
export type FollowUpGroup = {athlete: {id: number; label: string}; items: FollowUpItem[]};

export function getFollowUp(): Promise<{days: number; athletes: FollowUpGroup[]}> {
 return apiFetch(`${API_BASE}/coach/follow-up/`).then(r => r.json());
}

export function markFollowUp(athleteId: number, key: string, reviewed: boolean): Promise<{key: string; reviewed_at: string | null}> {
 return apiFetch(`${API_BASE}/coach/follow-up/`, {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({athlete_id: athleteId, key, reviewed}),
 }).then(r => r.json());
}
