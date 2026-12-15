import {apiFetch, API_BASE} from './index';

// Whether a private calendar feed link exists. The link itself comes back only when it's made or replaced.
export interface CalendarFeedStatus {active: boolean; created_at?: string | null; url?: string; webcal_url?: string}

// The rider's own plan, or (with athleteId) a coached athlete's plan for their coach.
const feedUrl = (athleteId?: number) => athleteId === undefined
 ? `${API_BASE}/calendar-feed/` : `${API_BASE}/coach/athletes/${athleteId}/calendar-feed/`;

function asStatus(reply: unknown): CalendarFeedStatus {
 const data = reply as CalendarFeedStatus | null;
 if (!data || typeof data.active !== 'boolean') throw new Error('The server sent an unexpected reply.');
 return data;
}

export const getCalendarFeed = (athleteId?: number) => apiFetch(feedUrl(athleteId)).then(r => r.json()).then(asStatus);
// A new link; any earlier one stops working.
export const makeCalendarFeed = (athleteId?: number) => apiFetch(feedUrl(athleteId), {method: 'POST'}).then(r => r.json()).then(asStatus);
export const removeCalendarFeed = (athleteId?: number) => apiFetch(feedUrl(athleteId), {method: 'DELETE'}).then(r => r.json()).then(asStatus);
