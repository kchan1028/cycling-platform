import {apiFetch, API_BASE} from './index';

// One file of a ride history zip once it's been handled: imported, imported but overlapping a ride already on
// file (so it's in the duplicate review), or skipped with the reason.
export interface FitArchiveFile {
 name: string;
 status: 'imported' | 'review' | 'skipped';
 reason: string;
 activity: {id: number; name: string; started_at: string} | null;
}

export interface FitArchiveImport {
 id: number;
 archive_name: string;
 status: 'running' | 'done' | 'stopped';
 stop_reason: string;
 keep_files: boolean;
 total: number;
 remaining: number;
 imported: number;
 review: number;
 skipped: number;
 ignored_entries: number;
 files: FitArchiveFile[];
}

const asImport = (response: Response) => response.json().then(body => body.import as FitArchiveImport | null);

export function getLatestFitArchiveImport(): Promise<FitArchiveImport | null> {
 return apiFetch(API_BASE + '/fit/imports/', {background: true}).then(asImport);
}

export function startFitArchiveImport(file: File, keepFiles: boolean): Promise<FitArchiveImport> {
 const body = new FormData();
 body.append('file', file);
 if (keepFiles) body.append('keep_files', 'true');
 return apiFetch(API_BASE + '/fit/imports/', {method: 'POST', body}).then(asImport) as Promise<FitArchiveImport>;
}

// Imports the next batch (a few seconds of work) and returns the progress; null if the import was deleted
// meanwhile (dismissed in another tab, replaced, or consent withdrawn).
export function continueFitArchiveImport(id: number): Promise<FitArchiveImport | null> {
 return apiFetch(`${API_BASE}/fit/imports/${id}/continue/`, {method: 'POST', background: true}).then(asImport);
}

export function stopFitArchiveImport(id: number): Promise<FitArchiveImport | null> {
 return apiFetch(`${API_BASE}/fit/imports/${id}/`, {method: 'POST'}).then(asImport);
}

export function dismissFitArchiveImport(id: number): Promise<void> {
 return apiFetch(`${API_BASE}/fit/imports/${id}/`, {method: 'DELETE'}).then(() => undefined);
}
