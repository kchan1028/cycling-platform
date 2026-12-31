import React, {useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import type {FitArchiveFile} from '../api/fitArchive';
import BusyButton from './BusyButton';
import type {FitArchiveControls} from '../hooks/useFitArchiveImport';
import {STRAVA_ENABLED} from '../features';

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function FileOutcome({file}: {file: FitArchiveFile}) {
 return (
  <li>
   <strong>{file.name}</strong>
   {file.activity && <> → <Link to={`/activities/${file.activity.id}`}>{file.activity.name}</Link></>}
   {file.reason && <span className="fit-archive-reason"> {file.reason}</span>}
  </li>
 );
}

// Ride history from a zip of FIT files (a Garmin Connect or Wahoo export, for instance): the zip imports in the
// background with progress, then a report of what was imported, what overlaps a ride already on file (those
// go to the duplicate review) and what was skipped and why.
export default function FitArchiveImport({controls}: {controls: FitArchiveControls}) {
 const {job, running, busy, error} = controls;
 const input = useRef<HTMLInputElement>(null);
 const [keepFiles, setKeepFiles] = useState(false);
 const active = job?.status === 'running';

 const choose = (event: React.ChangeEvent<HTMLInputElement>) => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (file) controls.start(file, keepFiles);
 };

 const handled = job ? job.total - job.remaining : 0;
 const review = job?.files.filter(file => file.status === 'review') ?? [];
 const skipped = job?.files.filter(file => file.status === 'skipped') ?? [];
 const imported = job?.files.filter(file => file.status === 'imported') ?? [];

 return (
  <section className="fit-archive" aria-labelledby="fit-archive-heading">
   <h2 id="fit-archive-heading">Import ride history from FIT files</h2>
   {!active && (
    <>
     <p className="fit-archive-hint">Upload a zip of .FIT files, such as a Garmin Connect or Wahoo account export, to add {STRAVA_ENABLED ? 'rides that aren’t on Strava' : 'your past rides'}. Up to 1,000 files and 200 MB per zip. Rides that overlap one you already have go to the duplicate
      review so you can choose which to keep.</p>
     <div className="fit-archive-actions">
      <input ref={input} type="file" accept=".zip,application/zip" hidden onChange={choose} aria-label="Ride history zip file"/>
      <BusyButton type="button" className="outline" disabled={busy} aria-busy={busy} onClick={() => input.current?.click()}>
       Choose zip file</BusyButton>
      <label className="fit-archive-keep">
       <input type="checkbox" checked={keepFiles} disabled={busy} onChange={event => setKeepFiles(event.target.checked)}/>
       Keep the original files with their rides, so you and any coach you’ve accepted can open their timelines later
      </label>
     </div>
    </>
   )}

   {job && (
    <div className="fit-archive-progress" role="status">
     {active ? (
      <>
       <p>Importing {job.archive_name}: {handled.toLocaleString()} of {count(job.total, 'file')} checked
        {running ? '…' : '. Paused.'}</p>
       <progress max={job.total} value={handled} aria-label="Ride history import progress"/>
      </>
     ) : (
      <p>{job.status === 'done' ? `Finished importing ${job.archive_name}.` : `Import of ${job.archive_name} stopped. ${job.stop_reason}`}</p>
     )}
     <p>{count(job.imported, 'ride')} imported · {count(job.review, 'ride')} for duplicate review · {count(job.skipped, 'file')} skipped
      {job.ignored_entries > 0 ? ` · ${count(job.ignored_entries, 'other file')} in the zip ignored (not .FIT)` : ''}</p>
    </div>
   )}
   {error && <p className="fit-archive-error" role="status">{error}</p>}

   {job && (
    <div className="fit-archive-actions">
     {active && !running && <button type="button" onClick={controls.resume} disabled={busy}>Resume import</button>}
     {active && <button type="button" className="outline" onClick={controls.stop} disabled={busy}>Stop import</button>}
     {!active && <button type="button" className="outline" onClick={controls.dismiss} disabled={busy}>Dismiss report</button>}
    </div>
   )}

   {review.length > 0 && (
    <details className="fit-archive-report" open={!active}>
     <summary>Sent to duplicate review ({review.length})</summary>
     <p className="fit-archive-hint">These overlap a ride you already have. Choose which record to keep in Possible duplicate rides.</p>
     <ul>{review.map((file, i) => <FileOutcome key={`r${i}`} file={file}/>)}</ul>
    </details>
   )}
   {skipped.length > 0 && (
    <details className="fit-archive-report">
     <summary>Skipped ({skipped.length})</summary>
     <ul>{skipped.map((file, i) => <FileOutcome key={`s${i}`} file={file}/>)}</ul>
    </details>
   )}
   {imported.length > 0 && (
    <details className="fit-archive-report">
     <summary>Imported ({imported.length})</summary>
     <ul>{imported.map((file, i) => <FileOutcome key={`i${i}`} file={file}/>)}</ul>
    </details>
   )}
  </section>
 );
}
