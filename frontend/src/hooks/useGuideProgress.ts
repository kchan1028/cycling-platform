import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {Athlete, SetupStepKey, Workout} from '../types/types';
import {DEVICE_CONNECTION_CHANGED, getProviderStatus} from '../api/deviceExport';
import {getSetupStatus, isGuideKey, MAX_GUIDE_MARKS, saveGuidesRead, SETUP_CHANGED, type SetupStatus} from '../api/guides';
import {SETUP_GUIDES, type SetupGuide} from '../pages/learn/guideContent';
import {profileGapNote} from '../utils/powerProfile';

// note: what would finish a step the rider can't finish yet (the power profile's missing rides).
export interface SetupStep {guide: SetupGuide; done: boolean; note?: string}

export interface GuideProgress {
 // False until the real rider has loaded; nothing personal is shown before then.
 loaded: boolean;
 steps: SetupStep[];
 remaining: number;
 // The goal, notification and power profile steps couldn't be checked; the ones already done still show.
 setupCheckFailed: boolean;
 // In-app guide slugs and public guide paths the rider has opened.
 read: ReadonlySet<string>;
 markRead: (key: string) => void;
}

// Read marks live on the rider's account, so they follow the rider to every
// device; this browser keeps a copy so a mark shows at once and survives a
// failed save. Setup progress comes from the account itself.
const storageKey = (athleteId: number | undefined) => `surgeiq.guides.read.${athleteId ?? 'me'}`;

function storeRead(key: string, marks: Iterable<string>) {
 try { window.localStorage.setItem(key, JSON.stringify([...marks])); } catch { /* storage blocked: keep it for this visit */ }
}

function loadRead(key: string): Set<string> {
 try {
  const saved = JSON.parse(window.localStorage.getItem(key) || '[]');
  return new Set(Array.isArray(saved) ? saved.filter((item): item is string => typeof item === 'string') : []);
 } catch {
  return new Set();
 }
}

export function useGuideProgress({athlete, loaded, stravaConnected, ridesCount, workouts, upcoming}: {
 athlete: Athlete;
 loaded: boolean;
 stravaConnected: boolean;
 ridesCount: number;
 // Loaded only on Calendar and Activities; the dashboard's saved workouts cover the other pages.
 workouts: Workout[];
 upcoming: Workout[];
}): GuideProgress {
 const key = storageKey(athlete.id);
 const accountMarks = athlete.guides_read;
 const [read, setRead] = useState<Set<string>>(() => new Set([...loadRead(key), ...(accountMarks ?? [])]));
 // A different rider (the demo rider, then the real one) starts from their own marks
 // only. Reset while rendering, before any child's effect, so a guide opened by its
 // link can mark itself read on the same render the rider loads.
 const [shownKey, setShownKey] = useState(key);
 if (shownKey !== key) {
  setShownKey(key);
  setRead(new Set([...loadRead(key), ...(accountMarks ?? [])]));
 }
 const [deviceConnected, setDeviceConnected] = useState(false);
 // Each answer is kept with the rider it belongs to, so another rider's steps never show, even for one render.
 const [setupFor, setSetupFor] = useState<{athleteId: number | undefined; status: SetupStatus | null; failed: boolean} | null>(null);
 const current = setupFor?.athleteId === athlete.id ? setupFor : null;
 const setup = current?.status ?? null;
 const setupCheckFailed = current?.failed ?? false;
 // A different rider signed in on this browser: the account's marks are theirs.
 useEffect(() => { onAccount.current = new Set(); }, [key]);
 const latestRefresh = useRef(0);

 // Another tab may mark a guide read; pick that up without a reload.
 useEffect(() => {
  const onStorage = (event: StorageEvent) => {
   if (event.key === key) setRead(previous => new Set([...previous, ...loadRead(key)]));
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
 }, [key]);

 useEffect(() => {
  // Only the newest refresh may answer: a slow reply from before a
  // disconnect must not mark the device step done again.
  if (!loaded) return;
  const refresh = () => {
   const request = ++latestRefresh.current;
   Promise.allSettled([getProviderStatus('garmin'), getProviderStatus('wahoo')]).then(results => {
    if (request === latestRefresh.current) setDeviceConnected(results.some(result => result.status === 'fulfilled' && result.value.connected));
   });
  };
  refresh();
  window.addEventListener(DEVICE_CONNECTION_CHANGED, refresh);
  return () => { latestRefresh.current++; window.removeEventListener(DEVICE_CONNECTION_CHANGED, refresh); };
 }, [athlete.id, loaded]);

 // The steps worked out on the server; checked again when the rider saves a goal or a notification setting.
 const latestSetup = useRef(0);
 // Also checked again when rides come in, which can fill in the power profile.
 useEffect(() => {
  if (!loaded) return;
  const athleteId = athlete.id;
  const refresh = () => {
   const request = ++latestSetup.current;
   getSetupStatus().then(status => {
    if (request === latestSetup.current) setSetupFor({athleteId, status, failed: false});
   }).catch(() => {
    if (request === latestSetup.current) setSetupFor(previous => ({athleteId, failed: true,
     status: previous && previous.athleteId === athleteId ? previous.status : null}));
   });
  };
  refresh();
  window.addEventListener(SETUP_CHANGED, refresh);
  return () => { latestSetup.current++; window.removeEventListener(SETUP_CHANGED, refresh); };
 }, [athlete.id, loaded, ridesCount]);

 // Adds marks from the account; the account answers with every mark it has.
 const merge = useCallback((marks: string[]) => {
  if (!marks.length) return;
  const next = new Set([...loadRead(key), ...marks]);
  storeRead(key, next);
  setRead(previous => marks.every(mark => previous.has(mark)) ? previous : new Set([...previous, ...next]));
 }, [key]);

 // Marks the account is known to hold, so reopening a guide doesn't send it again.
 const onAccount = useRef(new Set<string>());
 const currentKey = useRef(key);
 currentKey.current = key;
 // Marks being saved now, so the load-time sync doesn't send a guide's own save again.
 const saving = useRef(new Set<string>());
 const save = useCallback((marks: string[]) => {
  // Keyed by rider too, so another rider's save of the same guide is never skipped.
  const inFlight = (mark: string) => `${key} ${mark}`;
  const valid = marks.filter(mark => isGuideKey(mark) && !saving.current.has(inFlight(mark))).slice(0, MAX_GUIDE_MARKS);
  if (!valid.length) return;
  valid.forEach(mark => saving.current.add(inFlight(mark)));
  const done = () => valid.forEach(mark => saving.current.delete(inFlight(mark)));
  saveGuidesRead(valid).finally(done).then(saved => {
   if (currentKey.current !== key) return;   // the rider changed while this was saving
   saved.forEach(mark => onAccount.current.add(mark));
   merge(saved);
  }).catch(() => { /* kept in this browser; sent again on the next load */ });
 }, [merge, key]);

 // Once the rider has loaded: take the account's marks, and send any this
 // browser has that the account lacks (marks made offline or before this existed).
 useEffect(() => {
  if (!loaded) return;
  const saved = accountMarks ?? [];
  saved.forEach(mark => onAccount.current.add(mark));
  merge(saved);
  const missing = [...loadRead(key)].filter(mark => !saved.includes(mark));
  if (missing.length) save(missing);
 }, [loaded, key, accountMarks, merge, save]);

 const markRead = useCallback((item: string) => {
  // Until the rider loads there is no account to keep marks under; Learn says so.
  if (!loaded) return;
  // Merge with what is stored now, so marks saved by another tab survive.
  merge([item]);
  // The guide page marks itself before this hook's effects run, so check the loaded marks too.
  if (!onAccount.current.has(item) && !accountMarks?.includes(item)) save([item]);
 }, [loaded, merge, save, accountMarks]);

 const steps = useMemo(() => {
  const saved = [...workouts, ...upcoming];
  // Done steps stay done: those saved on the account, plus any the latest check found.
  const setupDone = new Set<SetupStepKey>([...(athlete.setup_done ?? []), ...(setup?.done ?? [])]);
  const done: Record<SetupGuide['doneWhen'], (guide: SetupGuide) => boolean> = {
   rides: () => stravaConnected || ridesCount > 0,
   ftp: () => Boolean(athlete.performance_data_confirmed),
   plan: () => saved.some(workout => !workout.is_draft),
   // A live connection only: a workout sent before a disconnect doesn't count.
   device: () => deviceConnected,
   read: guide => read.has(guide.slug),
   goal: () => setupDone.has('goal'),
   notifications: () => setupDone.has('notifications'),
   power_profile: () => setupDone.has('power_profile'),
  };
  return SETUP_GUIDES.map(guide => {
   const stepDone = done[guide.doneWhen](guide);
   const gap = guide.doneWhen === 'power_profile' && !stepDone ? setup?.power_profile : null;
   return gap ? {guide, done: stepDone, note: profileGapNote(gap)} : {guide, done: stepDone};
  });
 }, [athlete.performance_data_confirmed, athlete.setup_done, deviceConnected, read, ridesCount, setup, stravaConnected, upcoming, workouts]);

 return {loaded, steps, remaining: loaded ? steps.filter(step => !step.done).length : 0, setupCheckFailed: loaded && setupCheckFailed, read, markRead};
}
