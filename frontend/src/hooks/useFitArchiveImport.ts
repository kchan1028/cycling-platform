import {useEffect, useRef, useState} from 'react';
import {
 continueFitArchiveImport, dismissFitArchiveImport, getLatestFitArchiveImport, startFitArchiveImport, stopFitArchiveImport,
 type FitArchiveImport,
} from '../api/fitArchive';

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
 const looping = useRef(false);
 const mounted = useRef(true);
 const ridesChanged = useRef(onRidesChanged);
 ridesChanged.current = onRidesChanged;

 const run = async (current: FitArchiveImport) => {
  if (looping.current || current.status !== 'running') return;
  looping.current = true;
  setRunning(true);
  setError('');
  let latest = current;
  try {
   while (mounted.current && latest.status === 'running') {
    const next = await continueFitArchiveImport(latest.id);
    const added = next.imported + next.review > latest.imported + latest.review;
    latest = next;
    if (!mounted.current) return;
    setJob(next);
    if (added) ridesChanged.current();
   }
  } catch (err) {
   if (mounted.current) setError(`The import paused: ${err instanceof Error ? err.message : 'request failed'}`);
  } finally {
   looping.current = false;
   if (mounted.current) setRunning(false);
  }
 };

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
  catch (err) { setError(err instanceof Error ? err.message : 'Request failed.'); }
  finally { setBusy(false); }
 };

 return {
  job, running, busy, error,
  start: (file, keepFiles) => act(async () => {
   const started = await startFitArchiveImport(file, keepFiles);
   setJob(started);
   run(started);
  }),
  resume: () => { if (job) run(job); },
  stop: () => act(async () => { if (job) setJob(await stopFitArchiveImport(job.id)); }),
  dismiss: () => act(async () => {
   if (job) await dismissFitArchiveImport(job.id);
   setJob(null);
  }),
 };
}
