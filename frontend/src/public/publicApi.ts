import type {CanonicalStructure, ExportIssue} from '../types/types';
import {API_BASE} from '../api';

// Public, no-account endpoints: turn a structured workout into a FIT workout
// file (or its message preview). Nothing is stored server-side.
export interface FitPreview {
 steps: Record<string, any>[];
 issues: ExportIssue[];
}

async function post(body: object) {
 const response = await fetch(API_BASE + '/public/fit-workout/', {
  method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body),
 });
 if (!response.ok) {
  const data = await response.json().catch(() => ({}));
  throw new Error(data.detail || 'The workout could not be converted.');
 }
 return response;
}

export async function previewFitWorkout(name: string, structure: CanonicalStructure): Promise<FitPreview> {
 return (await post({name, structure, preview: true})).json();
}

export async function downloadPublicFit(name: string, structure: CanonicalStructure) {
 const response = await post({name, structure});
 const url = URL.createObjectURL(await response.blob());
 const a = document.createElement('a');
 a.href = url;
 a.download = (name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'workout') + '.fit';
 document.body.appendChild(a);
 a.click();
 a.remove();
 URL.revokeObjectURL(url);
}
