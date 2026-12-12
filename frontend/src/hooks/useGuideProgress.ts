import {useCallback, useEffect, useMemo, useState} from 'react';
import type {Athlete, Workout} from '../types/types';
import {DEVICE_CONNECTION_CHANGED, getProviderStatus} from '../api/deviceExport';
import {SETUP_GUIDES, type SetupGuide} from '../pages/learn/guideContent';

export interface SetupStep {guide: SetupGuide; done: boolean}

export interface GuideProgress {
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

export function useGuideProgress({athlete, stravaConnected, ridesCount, workouts, upcoming}: {
 athlete: Athlete;
 stravaConnected: boolean;
 ridesCount: number;
 // Loaded only on Calendar and Activities; the dashboard's saved workouts cover the other pages.
 workouts: Workout[];
 upcoming: Workout[];
}): GuideProgress {
 const key = storageKey(athlete.id);
 const [read, setRead] = useState<Set<string>>(() => loadRead(key));
 const [deviceConnected, setDeviceConnected] = useState(false);

 // Another tab may mark a guide read; pick that up without a reload.
 useEffect(() => {
  setRead(loadRead(key));
  const onStorage = (event: StorageEvent) => { if (event.key === key) setRead(loadRead(key)); };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
 }, [key]);

 useEffect(() => {
  let current = true;
  const refresh = () => {
   Promise.allSettled([getProviderStatus('garmin'), getProviderStatus('wahoo')]).then(results => {
    if (current) setDeviceConnected(results.some(result => result.status === 'fulfilled' && result.value.connected));
   });
  };
  refresh();
  window.addEventListener(DEVICE_CONNECTION_CHANGED, refresh);
  return () => { current = false; window.removeEventListener(DEVICE_CONNECTION_CHANGED, refresh); };
 }, [athlete.id]);

 const markRead = useCallback((item: string) => {
  // Merge with what is stored now, so marks saved by another tab survive.
  const next = new Set([...loadRead(key), item]);
  try { window.localStorage.setItem(key, JSON.stringify([...next])); } catch { /* storage blocked: keep it for this visit */ }
  setRead(previous => previous.has(item) && previous.size >= next.size ? previous : new Set([...previous, ...next]));
 }, [key]);

 const steps = useMemo(() => {
  const saved = [...workouts, ...upcoming];
  const sentToDevice = saved.some(workout => Object.values(workout.device_status ?? {}).some(Boolean));
  const done: Record<SetupGuide['doneWhen'], (guide: SetupGuide) => boolean> = {
   rides: () => stravaConnected || ridesCount > 0,
   ftp: () => Boolean(athlete.performance_data_confirmed),
   plan: () => saved.some(workout => !workout.is_draft),
   device: () => deviceConnected || sentToDevice,
   read: guide => read.has(guide.slug),
  };
  return SETUP_GUIDES.map(guide => ({guide, done: done[guide.doneWhen](guide)}));
 }, [athlete.performance_data_confirmed, deviceConnected, read, ridesCount, stravaConnected, upcoming, workouts]);

 return {steps, remaining: steps.filter(step => !step.done).length, read, markRead};
}
