import {trackRequest} from './requestActivity';

export const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api';
let csrfToken = '';

export class ApiRequestError extends Error {
 // `code` names a case the caller handles itself, e.g. 'invite_required' at sign-up.
 constructor(message: string, readonly status: number, readonly code?: string) {
  super(message);
 }
}

export function setCsrfToken(token: string) {
 csrfToken = token;
}

export function apiFetch(url: string, {background, ...options}: RequestInit & {background?: boolean} = {}) {
 const request = fetchWithSession(url, options);
 return background ? request : trackRequest(request);
}

async function fetchWithSession(url: string, options: RequestInit) {
 const response = await fetch(url, {
  ...options,
  credentials: 'include',
  headers: {...options.headers, ...(!['GET', 'HEAD'].includes(options.method || 'GET') ? {'X-CSRFToken': csrfToken} : {})},
 });
 if (response.status === 403) {
  const session = await fetch(API_BASE + '/auth/session/', {credentials: 'include'}).then(r => r.json());
  if (!session.user) window.dispatchEvent(new Event('session-expired'));
 }
 if (!response.ok) {
  const data = await response.json().catch(() => ({}));
  // The status travels with the message, so a caller can react to e.g. a 409 conflict.
  throw new ApiRequestError(data.detail || Object.entries(data).map(([field, errors]) => field + ': ' + (Array.isArray(errors) ? errors.join(' ') : errors)).join(' ') || 'Request failed. Please try again.', response.status, typeof data.code === 'string' ? data.code : undefined);
 }
 return response;
}
