import {apiFetch, API_BASE} from './index';

export interface AccountInvite {
 id: number;
 email: string;
 created_at: string;
 emailed_at: string | null;
 // The rider asked for an invite again while this one was unused: the link was lost or expired.
 asked_again_at: string | null;
 used_at: string | null;
 status: 'unused' | 'used';
}

export interface InviteRequest {
 id: number;
 email: string;
 note: string;
 created_at: string;
}

export interface InviteList {
 invite_only: boolean;
 invites: AccountInvite[];
 requests: InviteRequest[];
}

const json = {'Content-Type': 'application/json'};

// Admin-only: the invite list that gates sign-up, and riders' requests for an invite.
export function getInvites(): Promise<InviteList> {
 return apiFetch(`${API_BASE}/admin/invites/`).then(r => r.json());
}

// Invites by email, or from a waiting request (which the invite then replaces).
export function addInvite(target: {email: string} | {request_id: number}): Promise<AccountInvite> {
 return apiFetch(`${API_BASE}/admin/invites/`, {method: 'POST', headers: json, body: JSON.stringify(target)}).then(r => r.json());
}

export function removeInvite(id: number) {
 return apiFetch(`${API_BASE}/admin/invites/${id}/`, {method: 'DELETE'});
}

export function emailInvite(id: number): Promise<AccountInvite> {
 return apiFetch(`${API_BASE}/admin/invites/${id}/email/`, {method: 'POST'}).then(r => r.json());
}

export function dismissRequest(id: number) {
 return apiFetch(`${API_BASE}/admin/invite-requests/${id}/`, {method: 'DELETE'});
}
