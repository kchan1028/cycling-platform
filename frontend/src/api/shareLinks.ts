import {apiFetch, API_BASE} from './index';

export interface ShareLinkItem {
 id: number; slug: string; kind: 'ride' | 'recap'; created_at: string;
 ride: {id: number; name: string} | null; month: string | null; includes_route: boolean;
}

// What a public link shows: one ride (FIT or Wahoo data only) or a month of those rides.
export interface SharedEffort {seconds: number; watts: number; new_best?: boolean}
export type SharedPayload =
 | {kind: 'ride'; rider: string; name: string; date: string; duration_seconds: number; distance_km: number | null;
    elevation_m: number | null; avg_power: number | null; best_efforts: SharedEffort[]; route: [number, number][][] | null}
 | {kind: 'recap'; rider: string; month: string; rides: number; hours: number; distance_km: number; elevation_m: number | null;
    biggest_ride: {name: string; distance_km: number | null; hours: number; date: string} | null;
    best_efforts: SharedEffort[]; sources_note: string};

const URL = `${API_BASE}/shares/`;
const post = (body: unknown): RequestInit => ({method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});

async function asLinks(response: Response): Promise<{links: ShareLinkItem[]; created?: string}> {
 const reply = await response.json();
 if (!reply || !Array.isArray(reply.links)) throw new Error('The server sent an unexpected reply.');
 return reply;
}

export const sharedUrl = (slug: string) => `${window.location.origin}/s/${slug}`;
export const listShareLinks = () => apiFetch(URL).then(asLinks);
export const shareRide = (activityId: number, includeRoute: boolean) =>
 apiFetch(URL, post({kind: 'ride', activity_id: activityId, include_route: includeRoute})).then(asLinks);
export const shareRecap = (month: string) => apiFetch(URL, post({kind: 'recap', month})).then(asLinks);
export const revokeShareLink = (id: number) => apiFetch(`${URL}${id}/`, {method: 'DELETE'}).then(asLinks);

// The public read needs no sign-in, so it doesn't go through apiFetch's session handling.
export async function getShared(slug: string): Promise<SharedPayload | null> {
 const response = await fetch(`${API_BASE}/shared/${encodeURIComponent(slug)}/`);
 if (response.status === 404) return null;
 if (!response.ok) throw new Error('Couldn’t load this page. Try again.');
 return response.json();
}
