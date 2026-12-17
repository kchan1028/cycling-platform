import {apiFetch, API_BASE} from './index';
import type {RaceType} from '../utils/raceTypes';

export interface NewEventInput {
 title: string;
 description?: string;
 event_type: 'race' | 'run' | 'club' | 'heat_camp' | 'altitude_camp' | 'other';
 event_date: string;
 // The last day of a stage race or other multi-day event; null for one day.
 end_date?: string | null;
 // A, B or C for a race on the rider's own calendar; empty when not ranked.
 priority?: '' | 'A' | 'B' | 'C';
 // The kind of race, for races only; empty when not set.
 race_type?: RaceType | '';
 location?: string;
 link?: string;
}

// The current athlete's own calendar events: ones they created for
// themselves, ones a coach assigned onto their calendar, and any
// announcement whose target location matches their own home_location.
export function getEvents() {
 return apiFetch(API_BASE + '/events/').then(r => r.json());
}

export function createEvent(input: NewEventInput) {
 return apiFetch(API_BASE + '/events/', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify(input),
 }).then(r => r.json());
}

// Edit an event you created — your own personal event, or (as a coach) one
// you assigned onto an athlete's calendar.
export function updateEvent(eventId: number, input: Partial<NewEventInput>) {
 return apiFetch(API_BASE + '/events/' + eventId + '/', {
  method: 'PATCH',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify(input),
 }).then(r => r.json());
}

export function deleteEvent(eventId: number) {
 return apiFetch(API_BASE + '/events/' + eventId + '/', {method: 'DELETE'});
}

// A coach creating an event directly on a specific coached athlete's calendar.
export function assignEvent(athleteId: number, input: NewEventInput) {
 return apiFetch(API_BASE + '/coach/athletes/' + athleteId + '/events/', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify(input),
 }).then(r => r.json());
}

// Admin-only: broadcast an event to every athlete whose home_location matches.
export function getAnnouncements() {
 return apiFetch(API_BASE + '/admin/announcements/').then(r => r.json());
}

export function createAnnouncement(input: NewEventInput) {
 return apiFetch(API_BASE + '/admin/announcements/', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify(input),
 }).then(r => r.json());
}

export function updateAnnouncement(eventId: number, input: Partial<NewEventInput>) {
 return apiFetch(API_BASE + '/admin/announcements/' + eventId + '/', {
  method: 'PATCH',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify(input),
 }).then(r => r.json());
}

export function deleteAnnouncement(eventId: number) {
 return apiFetch(API_BASE + '/admin/announcements/' + eventId + '/', {method: 'DELETE'});
}

// Browse every announcement — not just ones matching your own home location —
// so you can join one from elsewhere and add it to your own calendar.
export function discoverEvents() {
 return apiFetch(API_BASE + '/events/discover/').then(r => r.json());
}

export function joinEvent(eventId: number) {
 return apiFetch(API_BASE + '/events/' + eventId + '/join/', {method: 'POST'}).then(r => r.json());
}

export function leaveEvent(eventId: number) {
 return apiFetch(API_BASE + '/events/' + eventId + '/join/', {method: 'DELETE'}).then(r => r.json());
}
