import React, {useEffect, useState} from 'react';
import {getScheduledJobs, type JobRunBrief, type ScheduledJob, type ScheduledJobsStatus} from '../api/scheduledJobs';
import './adminJobs.css';

const OUTCOME_LABEL: Record<string, string> = {running: 'Running', succeeded: 'Succeeded', failed: 'Failed', missed: 'Missed'};

function when(value: string | null | undefined) {
 return value ? new Date(value).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'}) : '';
}

// The job's health in words first; colour only repeats it.
function jobState(job: ScheduledJob): {label: string; tone: 'ok' | 'bad' | 'quiet'} {
 if (!job.enabled) return {label: 'Off', tone: 'quiet'};
 if (job.cut_off) return {label: 'Stopped mid-run', tone: 'bad'};
 if (job.overdue) return {label: 'Overdue', tone: 'bad'};
 if (job.running) return {label: 'Running', tone: 'quiet'};
 if (job.never_run) return {label: 'Not run yet', tone: 'quiet'};
 if (job.last_run && ['failed', 'missed'].includes(job.last_run.outcome)) return {label: `Last run ${job.last_run.outcome}`, tone: 'bad'};
 return {label: 'OK', tone: 'ok'};
}

function RunCell({run, showError}: {run: JobRunBrief | null; showError?: boolean}) {
 if (!run) return <span>Never</span>;
 return <>{when(run.started_at)}{showError && run.error && <small>{run.error}</small>}</>;
}

export default function AdminJobs() {
 const [status, setStatus] = useState<ScheduledJobsStatus | null>(null);
 const [error, setError] = useState('');
 const [job, setJob] = useState('');
 const [outcome, setOutcome] = useState('');

 useEffect(() => {
  let current = true;
  setError('');
  getScheduledJobs({job, outcome})
   .then(data => { if (current) setStatus(data); })
   .catch(err => { if (current) setError(err.message); });
  return () => { current = false; };
 }, [job, outcome]);

 return (
  <div className="admin-jobs">
   <header>
    <div>
     <span className="kicker">Admin Tools</span>
     <h1>Background jobs</h1>
     <p>Each job runs on its own schedule from the scheduler service. A failed or missed run is emailed to the owner once, until the job next succeeds.</p>
    </div>
   </header>
   {error && <p role="alert" style={{color: '#ff9090', margin: '16px 0 0'}}>{error}</p>}
   {status && !status.owner_email_set && <p className="notice">OWNER_EMAIL isn't set, so failures are shown here but not emailed.</p>}
   {!status && !error && <p style={{color: '#828d9d'}}>Loading…</p>}
   {status && (
    <>
     <section aria-labelledby="jobs-heading">
      <h2 id="jobs-heading">Jobs</h2>
      <div className="jobs-scroll" role="region" aria-label="Jobs table" tabIndex={0}>
       <table>
        <thead><tr><th scope="col">Job</th><th scope="col">Schedule</th><th scope="col">State</th><th scope="col">Last success</th><th scope="col">Last failure or miss</th><th scope="col">Next run</th></tr></thead>
        <tbody>
         {status.jobs.map(item => {
          const state = jobState(item);
          return (
           <tr key={item.name}>
            <th scope="row"><code>{item.command}</code>{item.why && <small>{item.why}</small>}</th>
            <td>{item.schedule}</td>
            <td><span className={`job-state ${state.tone}`}>{state.label}</span>{!item.enabled && <small>Needs Web Push keys</small>}</td>
            <td><RunCell run={item.last_success}/></td>
            <td><RunCell run={item.last_failure} showError/></td>
            <td>{item.enabled ? when(item.next_run_at) : ''}</td>
           </tr>
          );
         })}
        </tbody>
       </table>
      </div>
     </section>
     <section aria-labelledby="runs-heading">
      <h2 id="runs-heading">Latest runs</h2>
      <div className="filters">
       <label>Job
        <select value={job} onChange={event => setJob(event.target.value)}>
         <option value="">All jobs</option>
         {status.jobs.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
        </select>
       </label>
       <label>Outcome
        <select value={outcome} onChange={event => setOutcome(event.target.value)}>
         <option value="">All outcomes</option>
         {Object.entries(OUTCOME_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
       </label>
      </div>
      {status.runs.length === 0 ? <p style={{color: '#828d9d'}}>No runs recorded.</p> : (
       <div className="jobs-scroll" role="region" aria-label="Recent runs table" tabIndex={0}>
        <table>
         <caption className="sr-only">The latest {status.runs.length} runs; runs are kept for {status.keep_runs_days} days.</caption>
         <thead><tr><th scope="col">Job</th><th scope="col">Started</th><th scope="col">Finished</th><th scope="col">Outcome</th><th scope="col">Report</th></tr></thead>
         <tbody>
          {status.runs.map(run => (
           <tr key={run.id}>
            <th scope="row"><code>{run.job}</code></th>
            <td>{when(run.started_at)}</td>
            <td>{when(run.finished_at)}</td>
            <td><span className={`job-state ${run.outcome === 'succeeded' ? 'ok' : run.outcome === 'running' ? 'quiet' : 'bad'}`}>{OUTCOME_LABEL[run.outcome]}</span>{run.alerted && <small>Owner emailed</small>}</td>
            <td className="job-output">{[run.output.trim(), run.error].filter(Boolean).join('\n')}</td>
           </tr>
          ))}
         </tbody>
        </table>
       </div>
      )}
      <p style={{color: '#828d9d', fontSize: '12px'}}>Runs are kept for {status.keep_runs_days} days.</p>
     </section>
    </>
   )}
  </div>
 );
}
