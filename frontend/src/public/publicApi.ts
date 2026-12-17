import type {CanonicalStructure, ExportIssue} from '../types/types';
import {trackRequest} from '../api/requestActivity';
import {API_BASE} from '../api';
import {apiAvailable} from '../features';

const UNAVAILABLE = 'FIT download is temporarily unavailable. Please try again later.';

// Public, no-account endpoints: turn a structured workout into a FIT workout
// file (or its message preview). Nothing is stored server-side.
export interface FitPreview {
 steps: Record<string, any>[];
 issues: ExportIssue[];
}

async function post(body: object) {
 if (!apiAvailable()) throw new Error(UNAVAILABLE);
 const response = await fetch(API_BASE + '/public/fit-workout/', {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
 }).catch(() => { throw new Error(UNAVAILABLE); });
 if (!response.ok) {
  const data = await response.json().catch(() => ({}));
  throw new Error(data.detail || 'The workout could not be converted.');
 }
 return response;
}

export async function previewFitWorkout(name: string, structure: CanonicalStructure): Promise<FitPreview> {
 return trackRequest(post({name, structure, preview: true}).then(response => response.json()));
}

export async function downloadPublicFit(name: string, structure: CanonicalStructure) {
 const file = await trackRequest(post({name, structure}).then(response => response.blob()));
 const url = URL.createObjectURL(file);
 const a = document.createElement('a');
 a.href = url;
 a.download = (name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'workout') + '.fit';
 document.body.appendChild(a);
 a.click();
 a.remove();
 URL.revokeObjectURL(url);
}

// Public, no-account: asks the owner for an invite. The answer is the same
// whether or not the email was already listed, invited or signed up.
export async function requestInvite(fields: {email: string; note: string; website: string}): Promise<string> {
 if (!apiAvailable()) throw new Error('Invite requests can’t be sent from this page right now. Please try again later.');
 const response = await trackRequest(fetch(API_BASE + '/public/invite-request/', {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(fields),
 })).catch(() => { throw new Error('Your request didn’t send. Check your connection and try again.'); });
 const data = await response.json().catch(() => ({}));
 if (!response.ok) throw new Error(data.detail || 'Your request didn’t send. Please try again.');
 return data.detail;
}
