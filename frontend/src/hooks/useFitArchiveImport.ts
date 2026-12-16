import {useEffect, useRef, useState} from 'react';
import {ApiRequestError} from '../api';
import {
 continueFitArchiveImport, dismissFitArchiveImport, getLatestFitArchiveImport, startFitArchiveImport, stopFitArchiveImport,
 type FitArchiveImport,
} from '../api/fitArchive';

const STALLED_RETRY_MS = 5000;

export interface FitArchiveControls {
 job: FitArchiveImport | null;
 running: boolean;      // batches are being imported from this tab
 busy: boolean;         // starting, stopping or dismissing
 error: string;
 start: (file: File, keepFiles: boolean) => Promise<void>;
 resume: () => void;
 stop: () => Promise<void>;
 dismiss: () => Promise<void>;
}

// A ride history zip imports a batch at a time while the app is open, on any page; it carries on where it
// left off when the rider comes back. onRidesChanged reloads the rides (and so the duplicate review) after a
// batch that added some.
export function useFitArchiveImport({onRidesChanged}: {onRidesChanged: () => void}): FitArchiveControls {
 const [job, setJob] = useState<FitArchiveImport | null>(null);
 const [running, setRunning] = useState(false);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 // Each run of batches has its own number. Starting, stopping or dismissing moves it on, so a request still
 // in flight from an earlier run is ignored when it returns and that run ends.
 const runNumber = useRef(0);
 const mounted = useRef(true);
 const ridesChanged = useRef(onRidesChanged);
 ridesChanged.current = onRidesChanged;

 const run = async (current: FitArchiveImport) => {
  if (current.status !== 'running') return;
  const mine = ++runNumber.current;
  const live = () => mounted.current && runNumber.current === mine;
  setRunning(true);
  setError('');
  let latest = current;
  try {
   while (live() && latest.status === 'running') {
    const next = await continueFitArchiveImport(latest.id);
    if (!live()) return;
    if (!next) { setJob(null); return; }
    const added = next.imported + next.review > latest.imported + latest.review;
    // No file handled: another tab holds this import's batch, so wait before asking again.
    const stalled = next.status === 'running' && next.remaining === latest.remaining;
    latest = next;
    setJob(next);
    if (added) ridesChanged.current();
    if (stalled) await new Promise(resolve => setTimeout(resolve, STALLED_RETRY_MS));
   }
  } catch (err) {
   if (!live()) return;
   // Gone: dismissed or replaced in another tab, or consent withdrawn. Show whatever import is current instead.
   if (err instanceof ApiRequestError && err.status === 404) { showCurrent(); return; }
   setError(`The import paused: ${err instanceof Error ? err.message : 'request failed'}`);
  } finally {
   if (live()) setRunning(false);
  }
 };

 const showCurrent = () => {
  getLatestFitArchiveImport().then(latest => {
   if (!mounted.current) return;
   setJob(latest);
   if (latest) run(latest);
  }).catch(() => setJob(null));
 };

 // Ends the current run of batches (its in-flight reply is then ignored).
 const endRun = () => { runNumber.current++; setRunning(false); };

 useEffect(() => {
  mounted.current = true;
  getLatestFitArchiveImport().then(latest => {
   if (!mounted.current || !latest) return;
   setJob(latest);
   run(latest);
  }).catch(() => {});   // optional: the page works without it
  return () => { mounted.current = false; };
 }, []);

 const act = async (action: () => Promise<void>) => {
  setBusy(true);
  setError('');
  try { await action(); }
  catch (err) {
   if (err instanceof ApiRequestError && err.status === 404) showCurrent();   // already gone, as above
   else setError(err instanceof Error ? err.message : 'Request failed.');
  }
  finally { setBusy(false); }
 };

 return {
  job, running, busy, error,
  start: (file, keepFiles) => act(async () => {
   endRun();
   const started = await startFitArchiveImport(file, keepFiles);
   setJob(started);
   run(started);
  }),
  resume: () => { if (job) run(job); },
  stop: () => act(async () => {
   if (!job) return;
   endRun();
   const stopped = await stopFitArchiveImport(job.id);
   setJob(stopped);
   // The batch that was running may have added rides after the last progress this page saw.
   if (!stopped || stopped.imported + stopped.review > job.imported + job.review) ridesChanged.current();
  }),
  dismiss: () => act(async () => {
   endRun();
   if (job) await dismissFitArchiveImport(job.id);
   setJob(null);
  }),
 };
}
