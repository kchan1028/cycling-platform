import {apiFetch, API_BASE} from './index';

export type JobOutcome = 'running' | 'succeeded' | 'failed' | 'missed';

export interface JobRunBrief {
 started_at: string;
 finished_at: string | null;
 outcome: JobOutcome;
 output: string;
 error: string;
}

export interface ScheduledJob {
 name: string;
 command: string;
 schedule: string;
 why: string;
 enabled: boolean;
 last_run: JobRunBrief | null;
 last_success: JobRunBrief | null;
 last_failure: JobRunBrief | null;
 running: boolean;
 // Marked running, but its process stopped beating: it was killed mid-run.
 cut_off: boolean;
 never_run: boolean;
 overdue: boolean;
 next_run_at: string;
}

export interface JobRun extends JobRunBrief {
 id: number;
 job: string;
 alerted: boolean;
}

export interface ScheduledJobsStatus {
 jobs: ScheduledJob[];
 runs: JobRun[];
 owner_email_set: boolean;
 keep_runs_days: number;
}

// Admin-only: each background job's schedule and health, and the latest runs (optionally of one job or outcome).
export function getScheduledJobs(filters: {job?: string; outcome?: string} = {}): Promise<ScheduledJobsStatus> {
 const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value) as [string, string][]).toString();
 return apiFetch(`${API_BASE}/admin/jobs/${query ? `?${query}` : ''}`).then(r => r.json());
}
