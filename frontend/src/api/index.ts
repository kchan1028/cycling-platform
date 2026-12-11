export const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api';
let csrfToken = '';

export class ApiRequestError extends Error {
 constructor(message: string, readonly status: number) {
  super(message);
 }
}

export function setCsrfToken(token: string) {
 csrfToken = token;
}

export async function apiFetch(url, options: RequestInit = {}) {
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
  throw new ApiRequestError(data.detail || Object.entries(data).map(([field, errors]) => field + ': ' + (Array.isArray(errors) ? errors.join(' ') : errors)).join(' ') || 'Request failed. Please try again.', response.status);
 }
 return response;
}
