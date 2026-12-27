import {useEffect, useState} from 'react';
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

 const loadWorkouts = () => {
  setWorkoutsStatus(previous => previous === 'ready' ? previous : 'loading');
  getWorkouts()
   .then(loaded => {
    setWorkouts(loaded);
    setWorkoutsStatus('ready');
   })
   .catch(() => setWorkoutsStatus('error'));
 };

 useEffect(() => {
  // Matched as the router does, so /calendar/ loads them too.
  if (['/calendar', '/activities'].some(route => matchPath(route, pathname))) loadWorkouts();
 }, [pathname]);

 return {workouts, setWorkouts, workoutsStatus, loadWorkouts};
}
