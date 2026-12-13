import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {Athlete, Workout} from '../types/types';
import {DEVICE_CONNECTION_CHANGED, getProviderStatus} from '../api/deviceExport';
import {SETUP_GUIDES, type SetupGuide} from '../pages/learn/guideContent';

export interface SetupStep {guide: SetupGuide; done: boolean}

export interface GuideProgress {
 // False until the real rider has loaded; nothing personal is shown before then.
 loaded: boolean;
 steps: SetupStep[];
 remaining: number;
 // In-app guide slugs and public guide paths the rider has opened.
 read: ReadonlySet<string>;
 markRead: (key: string) => void;
}

// Read marks are a per-browser convenience; setup progress comes from the
// account itself, so it is the same on every device.
const storageKey = (athleteId: number | undefined) => `surgeiq.guides.read.${athleteId ?? 'me'}`;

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
 const [read, setRead] = useState<Set<string>>(() => loadRead(key));
 const [deviceConnected, setDeviceConnected] = useState(false);
 const latestRefresh = useRef(0);

 // Another tab may mark a guide read; pick that up without a reload.
 useEffect(() => {
  setRead(loadRead(key));
  const onStorage = (event: StorageEvent) => { if (event.key === key) setRead(loadRead(key)); };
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

 const markRead = useCallback((item: string) => {
  // Until the rider loads there is no account to keep marks under; Learn says so.
  if (!loaded) return;
  // Merge with what is stored now, so marks saved by another tab survive.
  const next = new Set([...loadRead(key), item]);
  try { window.localStorage.setItem(key, JSON.stringify([...next])); } catch { /* storage blocked: keep it for this visit */ }
  setRead(previous => previous.has(item) && previous.size >= next.size ? previous : new Set([...previous, ...next]));
 }, [key, loaded]);

 const steps = useMemo(() => {
  const saved = [...workouts, ...upcoming];
  const done: Record<SetupGuide['doneWhen'], (guide: SetupGuide) => boolean> = {
   rides: () => stravaConnected || ridesCount > 0,
   ftp: () => Boolean(athlete.performance_data_confirmed),
   plan: () => saved.some(workout => !workout.is_draft),
   // A live connection only: a workout sent before a disconnect doesn't count.
   device: () => deviceConnected,
   read: guide => read.has(guide.slug),
  };
  return SETUP_GUIDES.map(guide => ({guide, done: done[guide.doneWhen](guide)}));
 }, [athlete.performance_data_confirmed, deviceConnected, read, ridesCount, stravaConnected, upcoming, workouts]);

 return {loaded, steps, remaining: loaded ? steps.filter(step => !step.done).length : 0, read, markRead};
}
