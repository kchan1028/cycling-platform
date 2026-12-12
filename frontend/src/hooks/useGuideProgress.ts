import {useCallback, useEffect, useMemo, useState} from 'react';
import type {Athlete, Workout} from '../types/types';
import {getProviderStatus} from '../api/deviceExport';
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

 useEffect(() => { setRead(loadRead(key)); }, [key]);

 useEffect(() => {
  let cancelled = false;
  Promise.allSettled([getProviderStatus('garmin'), getProviderStatus('wahoo')]).then(results => {
   if (cancelled) return;
   setDeviceConnected(results.some(result => result.status === 'fulfilled' && result.value.connected));
  });
  return () => { cancelled = true; };
 }, [athlete.id]);

 const markRead = useCallback((item: string) => {
  setRead(previous => {
   if (previous.has(item)) return previous;
   const next = new Set(previous).add(item);
   try { window.localStorage.setItem(key, JSON.stringify([...next])); } catch { /* storage blocked: keep it for this visit */ }
   return next;
  });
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
