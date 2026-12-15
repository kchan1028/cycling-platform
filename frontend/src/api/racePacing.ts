import {apiFetch, API_BASE} from './index';

// A race's course for pacing: its elevation profile and the assumptions the plan uses.
export interface RaceCourse {
 name: string; distance_m: number; climbing_m: number; profile: [number, number][];
 cda: number; crr: number; bike_kg: number; uploaded_at: string; has_review_route?: boolean;
}
export interface PacingSection {
 start_m: number; end_m: number; grade_pct: number; target_w: number; speed_kmh: number; time_s: number; w_prime_kj: number;
}
export type RacePacing =
 | {status: 'no_course' | 'no_cp_fit' | 'no_weight'}
 | {status: 'paced'; sections: PacingSection[]; time_s: number; average_w: number; base_w: number;
    lowest_w_prime_kj: number; reserve_kj: number;
    // The calendar workout the plan was added to (null if not yet), and whether this viewer may add it.
    workout_id: number | null; can_add_workout: boolean;
    inputs: {cp_w: number; w_prime_kj: number; rider_kg: number; bike_kg: number; cda: number; crr: number}};

const courseUrl = (eventId: number) => `${API_BASE}/events/${eventId}/course/`;

// A reply that isn't a course or null is refused, so the panel never shows a course made of missing values.
function asCourse(reply: unknown): RaceCourse {
 const course = reply as RaceCourse | null;
 if (!course || typeof course.distance_m !== 'number' || typeof course.climbing_m !== 'number'
  || typeof course.cda !== 'number' || typeof course.crr !== 'number' || typeof course.bike_kg !== 'number'
  || !Array.isArray(course.profile)) {
  throw new Error('The server sent an unexpected reply.');
 }
 return course;
}

export function getRaceCourse(eventId: number): Promise<RaceCourse | null> {
 return apiFetch(courseUrl(eventId)).then(r => r.json()).then(reply => reply === null ? null : asCourse(reply));
}

export function uploadRaceCourse(eventId: number, file: File): Promise<RaceCourse> {
 const body = new FormData();
 body.append('file', file);
 return apiFetch(courseUrl(eventId), {method: 'PUT', body}).then(r => r.json()).then(asCourse);
}

export function saveCourseAssumptions(eventId: number, input: {cda: number; crr: number; bike_kg: number}): Promise<RaceCourse> {
 return apiFetch(courseUrl(eventId), {
  method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(input),
 }).then(r => r.json()).then(asCourse);
}

export function removeRaceCourse(eventId: number): Promise<void> {
 return apiFetch(courseUrl(eventId), {method: 'DELETE'}).then(() => undefined);
}

const PACING_STATUSES = ['no_course', 'no_cp_fit', 'no_weight', 'paced'];

export function getRacePacing(eventId: number): Promise<RacePacing> {
 return apiFetch(`${courseUrl(eventId)}pacing/`).then(r => r.json()).then((reply: RacePacing) => {
  if (!reply || !PACING_STATUSES.includes(reply.status) || (reply.status === 'paced' && !Array.isArray(reply.sections))) {
   throw new Error('The server sent an unexpected reply.');
  }
  return reply;
 });
}

// Adds the plan to the rider's calendar on race day as a structured workout, or updates the one added before.
export function addPacingWorkout(eventId: number): Promise<{workout_id: number; created: boolean}> {
 return apiFetch(`${courseUrl(eventId)}pacing/workout/`, {method: 'POST'}).then(r => r.json());
}
