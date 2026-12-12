import {useEffect, useState} from 'react';
import type {ComparisonPeriod, CyclingComparison, CyclingRideType} from '../api/trends';
import {getCyclingComparison} from '../api/trends';

export function usePerformanceTrends(first: ComparisonPeriod, second: ComparisonPeriod, rideType: CyclingRideType) {
 const {start: firstStart, end: firstEnd} = first;
 const {start: secondStart, end: secondEnd} = second;
 const key = [firstStart, firstEnd, secondStart, secondEnd, rideType].join('/');
 const [result, setResult] = useState<{key: string; data?: CyclingComparison; error?: string}>();
 const [attempt, setAttempt] = useState(0);

 useEffect(() => {
  const controller = new AbortController();
  getCyclingComparison(
   {start: firstStart, end: firstEnd},
   {start: secondStart, end: secondEnd},
   rideType, controller.signal,
  ).then(data => {
   if (!controller.signal.aborted) setResult({key, data});
  }).catch(error => {
   if (!controller.signal.aborted) setResult({key, error: error.message});
  });
  return () => controller.abort();
 }, [firstStart, firstEnd, secondStart, secondEnd, rideType, key, attempt]);

 return {
  result: result?.key === key ? result : undefined,
  refresh: () => setAttempt(previous => previous + 1),
  retry: () => { setResult(undefined); setAttempt(previous => previous + 1); },
 };
}
