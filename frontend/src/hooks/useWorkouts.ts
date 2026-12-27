import {useEffect, useRef, useState, type SetStateAction} from 'react';
import {matchPath, useLocation} from 'react-router-dom';
import type {LoadStatus, Workout} from '../types/types';
import {getWorkouts} from '../api/workouts';

// Fetches the workout list for Calendar and the ride details on Activities.
// setWorkouts is exposed directly too, since other flows (e.g. adding today's
// recommended workout from the Today tab) update the list without a full reload.
export function useWorkouts() {
 const {pathname} = useLocation();
 const [workouts, setWorkouts] = useState<Workout[]>([]);
 const [workoutsStatus, setWorkoutsStatus] = useState<LoadStatus>('loading');
 // True once the whole list has loaded: a workout added after a failed load doesn't make the list complete.
 const [workoutsLoaded, setWorkoutsLoaded] = useState(false);
 // Only the latest request counts, so a slow older reply can't replace a newer list.
 const latestRequest = useRef(0);
 const everLoaded = useRef(false);
 const refreshing = useRef(false);

 const loadWorkouts = () => {
  // Once loaded, a warning that the list may be out of date stays until a refresh works.
  if (!everLoaded.current) setWorkoutsStatus('loading');
  const request = ++latestRequest.current;
  refreshing.current = true;
  getWorkouts()
   .then(loaded => {
    if (request !== latestRequest.current) return;
    refreshing.current = false;
    everLoaded.current = true;
    setWorkouts(loaded);
    setWorkoutsStatus('ready'); setWorkoutsLoaded(true);
   })
   .catch(() => {
    if (request !== latestRequest.current) return;
    refreshing.current = false;
    setWorkoutsStatus('error');
   });
 };

 // For a change the server has already saved. A refresh under way may have been read before it, so it starts again.
 const changeWorkouts = (change: SetStateAction<Workout[]>) => {
  setWorkouts(change);
  if (refreshing.current) loadWorkouts();
 };

 useEffect(() => {
  // Matched as the router does, so /calendar/ loads them too.
  if (['/calendar', '/activities'].some(route => matchPath(route, pathname))) loadWorkouts();
 }, [pathname]);

 return {workouts, setWorkouts: changeWorkouts, workoutsStatus, workoutsLoaded, loadWorkouts};
}
